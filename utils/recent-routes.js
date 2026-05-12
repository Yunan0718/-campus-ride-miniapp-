/**
 * 最近发布路线（本机 Storage，按当前登录用户 openid 分 key；最多 3 条，按方向 + 起终点 + 上车点去重）
 */

const authStore = require("../services/auth-store.js");

/** 历史未分用户 key，已不再写入；仅保留常量名避免误删文档时引用 */
const LEGACY_STORAGE_KEY = "campus_recent_routes_v1";
const KEY_PREFIX = "campus_recent_routes_v2";
const MAX = 3;

/**
 * @returns {string}
 */
function storageKey() {
  const oid = String(authStore.getOpenid() || "").trim();
  const suffix = oid || "__nologin__";
  return `${KEY_PREFIX}_${suffix}`;
}

/**
 * @returns {unknown[]}
 */
function readList() {
  const key = storageKey();
  try {
    const raw = wx.getStorageSync(key);
    if (Array.isArray(raw)) {
      return raw;
    }
  } catch {
    // ignore
  }
  /** 首次升级：若当前用户 key 无数据，尝试沿用旧版未分用户数据一次 */
  if (String(authStore.getOpenid() || "").trim()) {
    try {
      const legacy = wx.getStorageSync(LEGACY_STORAGE_KEY);
      if (Array.isArray(legacy) && legacy.length) {
        wx.setStorageSync(key, legacy.slice(0, MAX));
        try {
          wx.removeStorageSync(LEGACY_STORAGE_KEY);
        } catch {
          // ignore
        }
        return legacy.slice(0, MAX);
      }
    } catch {
      // ignore
    }
  }
  return [];
}

/**
 * @param {unknown[]} list
 */
function writeList(list) {
  try {
    wx.setStorageSync(storageKey(), list.slice(0, MAX));
  } catch {
    // ignore
  }
}

/**
 * @param {{ direction: string, from: string, to: string, pickup_point?: string }} route
 */
function recordRoute(route) {
  const direction = route.direction;
  const from = route.from;
  const to = route.to;
  const pickup = typeof route.pickup_point === "string" ? route.pickup_point : "";
  if (!direction || !from || !to) {
    return;
  }
  const list = readList();
  const filtered = list.filter(
    (x) =>
      !(
        x &&
        x.direction === direction &&
        x.from === from &&
        x.to === to &&
        (typeof x.pickup_point === "string" ? x.pickup_point : "") === pickup
      )
  );
  filtered.unshift({ direction, from, to, pickup_point: pickup });
  writeList(filtered);
}

/**
 * @param {string} direction
 * @returns {{ direction: string, from: string, to: string, pickup_point: string, label: string }[]}
 */
function listForDirection(direction) {
  const list = readList();
  return list
    .filter((x) => x && x.direction === direction)
    .map((x) => {
      const pk = typeof x.pickup_point === "string" ? x.pickup_point : "";
      return {
        direction: x.direction,
        from: x.from,
        to: x.to,
        pickup_point: pk,
        label: `${x.from} → ${x.to}`,
        routeKey: `${String(x.direction)}|${String(x.from)}|${String(x.to)}|${pk}`
      };
    });
}

/**
 * 删除一条常用路线（与 recordRoute 同维度匹配）
 * @param {{ direction: string, from: string, to: string, pickup_point?: string }} route
 */
function removeRoute(route) {
  const direction = String(route.direction || "").trim();
  const from = String(route.from || "").trim();
  const to = String(route.to || "").trim();
  const pickup = typeof route.pickup_point === "string" ? route.pickup_point.trim() : "";
  if (!direction || !from || !to) {
    return;
  }
  const list = readList().filter((x) => {
    if (!x || String(x.direction || "").trim() !== direction) {
      return true;
    }
    const xf = String(x.from || "").trim();
    const xt = String(x.to || "").trim();
    const xp = (typeof x.pickup_point === "string" ? x.pickup_point : "").trim();
    return !(xf === from && xt === to && xp === pickup);
  });
  writeList(list);
}

module.exports = {
  recordRoute,
  listForDirection,
  removeRoute
};
