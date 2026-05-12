/**
 * 行程数据：微信云开发（云数据库 + 云函数写入）
 * 说明：读取走云数据库，写入/更新/状态变更走云函数以保证 openid 权限。
 */
const authStore = require("./auth-store.js");
const HOME_LIST_CACHE_TTL_MS = 8000;
const HOME_LIST_HARD_LIMIT = 300;
const homeListCacheMap = new Map();

function ensureOpenId() {
  const oid = authStore.getOpenid();
  return oid;
}

/**
 * @param {object} r
 */
function normalizeRow(r) {
  const ok = ["open", "full", "cancelled", "completed"];
  if (!r.trip_status || !ok.includes(String(r.trip_status))) {
    r.trip_status = "open";
  }
  if (typeof r.cancel_reason !== "string") {
    r.cancel_reason = "";
  }
  if (r.trip_status !== "full" && r.seats_before_full != null) {
    delete r.seats_before_full;
  }
  if (typeof r.pickup_point !== "string") {
    r.pickup_point = "";
  }
  if (typeof r.price_note !== "string") {
    r.price_note = "";
  }
  if (typeof r.car_plate !== "string") {
    r.car_plate = "";
  }
  if (typeof r.car_model !== "string") {
    r.car_model = "";
  }
  if (typeof r.luggage_note !== "string") {
    r.luggage_note = "";
  }
  if (typeof r.expected_price !== "string") {
    r.expected_price = "";
  }
  if (typeof r.vehicle_photo_file_id !== "string") {
    r.vehicle_photo_file_id = "";
  }
  if (typeof r.vehicle_info_text !== "string") {
    r.vehicle_info_text = "";
  }
  if (typeof r.ride_no !== "string") {
    r.ride_no = "";
  }
  if (!r.ride_no && (r._id || r.id)) {
    const baseId = String(r._id || r.id);
    r.ride_no = `R-${baseId.slice(-6).toUpperCase()}`;
  }
}

function getDb() {
  if (!wx.cloud || !wx.cloud.database) {
    throw new Error("未初始化云开发");
  }
  return wx.cloud.database();
}

function parseDepartAt(str) {
  const normalized = String(str).replace(/-/g, "/");
  const t = Date.parse(normalized);
  return Number.isNaN(t) ? 0 : t;
}

/**
 * @param {number} ts
 */
function dateKeyFromTs(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function todayKey() {
  return dateKeyFromTs(Date.now());
}

/**
 * @param {string} baseKey
 * @param {number} days
 */
function addDaysToKey(baseKey, days) {
  const parts = baseKey.split("-").map(Number);
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + days);
  return dateKeyFromTs(dt.getTime());
}

/**
 * 按具体出发日期（YYYY-MM-DD）筛选；空字符串表示不限制
 * @param {string} departStr
 * @param {string} dateKey
 */
function matchesFilterDate(departStr, dateKey) {
  const key = String(dateKey || "").trim();
  if (!key) {
    return true;
  }
  const t = parseDepartAt(departStr);
  if (!t) {
    return false;
  }
  return dateKeyFromTs(t) === key;
}

/**
 * @param {object} r
 * @param {string} [kw]
 */
function matchesKeyword(r, kw) {
  if (!kw || !String(kw).trim()) {
    return true;
  }
  const t = String(kw).trim().toLowerCase();
  const hay = `${r.from} ${r.to} ${r.pickup_point || ""} ${r.note || ""} ${r.price_note || ""}`.toLowerCase();
  return hay.includes(t);
}

/**
 * 首页地点筛选：关键词在对应字段中子串匹配（出发侧含上车点）
 * @param {object} r
 * @param {string} fromQ
 * @param {string} toQ
 */
function haversineKm(lat1, lon1, lat2, lon2) {
  const a1 = Number(lat1);
  const o1 = Number(lon1);
  const a2 = Number(lat2);
  const o2 = Number(lon2);
  if (![a1, o1, a2, o2].every((x) => Number.isFinite(x))) {
    return Number.POSITIVE_INFINITY;
  }
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(a2 - a1);
  const dLon = rad(o2 - o1);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rad(a1)) * Math.cos(rad(a2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function matchesRoutePlaceFilters(r, fromQ, toQ) {
  const fq = String(fromQ || "").trim().toLowerCase();
  const tq = String(toQ || "").trim().toLowerCase();
  if (fq) {
    const originHay = `${r.from} ${r.pickup_point || ""}`.toLowerCase();
    if (!originHay.includes(fq)) {
      return false;
    }
  }
  if (tq) {
    if (!String(r.to || "").toLowerCase().includes(tq)) {
      return false;
    }
  }
  return true;
}

function hasFiniteCoordPair(lat, lng) {
  return Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
}

/**
 * @param {{
 *   direction?: string,
 *   from?: string,
 *   to?: string,
 *   keyword?: string,
 *   filterDate?: string,
 *   onlyWithSeats?: boolean,
 *   excludeOpenIds?: string[],
 *   sortBy?: 'time'|'distance',
 *   userLat?: number,
 *   userLng?: number
 * }} filters
 * @returns {Array<object>}
 */
function listForHome(filters = {}) {
  const direction = filters.direction;
  const from = filters.from;
  const to = filters.to;
  const keyword = filters.keyword;
  const filterDate = typeof filters.filterDate === "string" ? filters.filterDate : "";
  const onlyWithSeats = Boolean(filters.onlyWithSeats);
  const excludeOpenIds = Array.isArray(filters.excludeOpenIds) ? filters.excludeOpenIds : [];
  const currentOpenid = String(ensureOpenId() || "").trim();
  const sortBy = filters.sortBy === "distance" ? "distance" : "time";
  const userLat = Number(filters.userLat);
  const userLng = Number(filters.userLng);

  const db = getDb();
  const where = { status: "active" };
  if (direction) where.direction = direction;
  const cacheKey = JSON.stringify({
    direction: String(direction || ""),
    from: String(from || "").trim(),
    to: String(to || "").trim(),
    keyword: String(keyword || "").trim(),
    filterDate,
    onlyWithSeats,
    sortBy,
    userLat: Number.isFinite(userLat) ? Number(userLat.toFixed(3)) : null,
    userLng: Number.isFinite(userLng) ? Number(userLng.toFixed(3)) : null,
    excludeOpenIds: excludeOpenIds.slice().sort(),
    currentOpenid
  });
  const now = Date.now();
  const cached = homeListCacheMap.get(cacheKey);
  if (cached && Array.isArray(cached.rows) && now - Number(cached.ts || 0) < HOME_LIST_CACHE_TTL_MS) {
    return Promise.resolve(cached.rows.map((x) => ({ ...x })));
  }
  if (cached && cached.inFlight) {
    return cached.inFlight.then((rows) => rows.map((x) => ({ ...x })));
  }
  const inFlight = (currentOpenid
    ? db
        .collection("user_blocks")
        .where({ blocker_openid: currentOpenid })
        .limit(200)
        .get()
        .then((r) => {
          const rows = Array.isArray(r && r.data) ? r.data : [];
          return rows.map((x) => String(x.blocked_openid || "").trim()).filter(Boolean);
        })
        .catch(() => [])
    : Promise.resolve([])
  )
    .then((serverBlockedIds) =>
      db
        .collection("rides")
        .where(where)
        .limit(HOME_LIST_HARD_LIMIT)
        .get()
        .then((res) => ({ res, serverBlockedIds }))
    )
    .then((res) => {
      const rows = Array.isArray(res && res.res && res.res.data) ? res.res.data : [];
      const serverBlockedIds = Array.isArray(res && res.serverBlockedIds) ? res.serverBlockedIds : [];
      const blockedOpenIdSet = new Set([...excludeOpenIds, ...serverBlockedIds].map((x) => String(x || "").trim()).filter(Boolean));
      rows.forEach(normalizeRow);
      const keep = rows.filter((r) => {
        const ts = r.trip_status || "open";
        return ts === "open" || ts === "full";
      });
      const filtered = keep.filter((r) => {
    if (direction && r.direction !== direction) {
      return false;
    }
    if (!matchesRoutePlaceFilters(r, from, to)) {
      return false;
    }
    if (!matchesKeyword(r, keyword)) {
      return false;
    }
    if (!matchesFilterDate(r.depart_at, filterDate)) {
      return false;
    }
    const tss = r.trip_status || "open";
    if (onlyWithSeats && (Number(r.seats_left) <= 0 || tss === "full")) {
      return false;
    }
    if (blockedOpenIdSet.size && blockedOpenIdSet.has(String(r.openid || "").trim())) {
      return false;
    }
    return true;
      });
      if (sortBy === "distance" && Number.isFinite(userLat) && Number.isFinite(userLng)) {
        filtered.forEach((row) => {
          row._has_from_coord = hasFiniteCoordPair(row.from_lat, row.from_lng);
          row._distance_km = row._has_from_coord
            ? haversineKm(userLat, userLng, row.from_lat, row.from_lng)
            : Number.POSITIVE_INFINITY;
        });
        filtered.sort((a, b) => {
          const da = Number(a._distance_km);
          const dbb = Number(b._distance_km);
          if (da !== dbb) {
            return da - dbb;
          }
          return parseDepartAt(a.depart_at) - parseDepartAt(b.depart_at);
        });
      } else {
        filtered.sort((a, b) => parseDepartAt(a.depart_at) - parseDepartAt(b.depart_at));
      }
      const mapped = filtered.map((x) => ({ ...x, id: x._id ? String(x._id) : x.id }));
      homeListCacheMap.set(cacheKey, { ts: Date.now(), rows: mapped });
      return mapped;
    })
    .catch((err) => {
      homeListCacheMap.delete(cacheKey);
      throw err;
    })
    .finally(() => {
      const state = homeListCacheMap.get(cacheKey);
      if (state) {
        delete state.inFlight;
        if (homeListCacheMap.size > 60) {
          const oldKey = homeListCacheMap.keys().next().value;
          if (oldKey) {
            homeListCacheMap.delete(oldKey);
          }
        }
      }
    });
  homeListCacheMap.set(cacheKey, { ts: now, inFlight });
  return inFlight.then((rows) => rows.map((x) => ({ ...x })));
}

/**
 * @param {string} id
 */
function getById(id) {
  const rid = String(id || "").trim();
  if (!rid) return Promise.resolve(null);
  const db = getDb();
  return db
    .collection("rides")
    .doc(rid)
    .get()
    .then((res) => {
      const row = res && res.data ? res.data : null;
      if (!row) return null;
      normalizeRow(row);
      return { ...row, id: row._id ? String(row._id) : rid };
    })
    .catch(() => null);
}

/**
 * @param {object} payload
 */
function pickFiniteCoord(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function publish(payload) {
  ensureOpenId();
  return wx.cloud
    .callFunction({
      name: "ridePublish",
      data: {
        direction: payload.direction,
        role: payload.role,
        from: payload.from,
        pickup_point: payload.pickup_point,
        to: payload.to,
        depart_at: payload.depart_at,
        seats_left: payload.seats_left,
        note: payload.note,
        price_note: payload.price_note,
        car_plate: payload.car_plate,
        car_model: payload.car_model,
        luggage_note: payload.luggage_note,
        expected_price: payload.expected_price,
        from_lat: payload.from_lat,
        from_lng: payload.from_lng,
        pickup_lat: payload.pickup_lat,
        pickup_lng: payload.pickup_lng,
        to_lat: payload.to_lat,
        to_lng: payload.to_lng,
        vehicle_photo_file_id: payload.vehicle_photo_file_id,
        vehicle_info_text: payload.vehicle_info_text
      }
    })
    .then((res) => {
      const out = res && res.result ? res.result : {};
      if (!out.ok) {
        throw new Error(out.message || "发布失败");
      }
      return getById(out.rideId);
    });
}

/**
 * 发布者更新行程字段
 * @param {string} id
 * @param {object} patch
 */
function updateRide(id, patch) {
  ensureOpenId();
  return wx.cloud
    .callFunction({
      name: "rideUpdate",
      data: {
        rideId: String(id || "").trim(),
        patch
      }
    })
    .then((res) => {
      const out = res && res.result ? res.result : {};
      return Boolean(out.ok);
    })
    .catch(() => false);
}

/**
 * 下架行程（仅 inactive；删除请用 removeById 云函数）
 * @param {string} id
 * @param {'inactive'|'deleted'} status
 */
function setStatus(id, status) {
  ensureOpenId();
  const rid = String(id || "").trim();
  if (!rid) return Promise.resolve(false);
  if (status === "deleted") {
    return removeById(rid);
  }
  return wx.cloud
    .callFunction({
      name: "rideOffline",
      data: { rideId: rid }
    })
    .then((res) => Boolean(res && res.result && res.result.ok))
    .catch(() => false);
}

/**
 * 行程子状态（展示/流程）；cancelled、completed 会将 status 置为 inactive（首页不可见）
 * @param {string} id
 * @param {'open'|'full'|'cancelled'|'completed'} tripStatus
 * @param {{ cancelReason?: string }} [opts]
 */
function setTripStatus(id, tripStatus, opts) {
  ensureOpenId();
  return wx.cloud
    .callFunction({
      name: "rideSetTripStatus",
      data: {
        rideId: String(id || "").trim(),
        tripStatus,
        cancelReason: opts && typeof opts.cancelReason === "string" ? opts.cancelReason : ""
      }
    })
    .then((res) => Boolean(res && res.result && res.result.ok))
    .catch(() => false);
}

function removeById(id) {
  ensureOpenId();
  return wx.cloud
    .callFunction({
      name: "rideRemove",
      data: { rideId: String(id || "").trim() }
    })
    .then((res) => Boolean(res && res.result && res.result.ok))
    .catch(() => false);
}

/**
 * @param {string} openid
 */
function listMine(openid) {
  const oid = String(openid || "").trim();
  if (!oid) return Promise.resolve([]);
  const db = getDb();
  return db
    .collection("rides")
    .where({ openid: oid })
    .get()
    .then((res) => {
      const rows = Array.isArray(res && res.data) ? res.data : [];
      rows.forEach(normalizeRow);
      rows.sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));
      return rows.map((x) => ({ ...x, id: x._id ? String(x._id) : x.id }));
    })
    .catch(() => []);
}

/**
 * 过期行程自动下架（服务端 rideExpireStale；可配合定时触发器）
 */
function expireStaleRides() {
  if (!wx.cloud || typeof wx.cloud.callFunction !== "function") {
    return Promise.resolve();
  }
  return wx.cloud.callFunction({ name: "rideExpireStale" }).catch(() => {});
}

function init() {
  ensureOpenId();
}

module.exports = {
  init,
  ensureOpenId,
  listForHome,
  getById,
  publish,
  updateRide,
  setStatus,
  setTripStatus,
  removeById,
  listMine,
  expireStaleRides
};
