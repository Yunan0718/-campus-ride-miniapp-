const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

async function secCheckText(content) {
  const text = String(content || "").trim();
  if (!text) return;
  try {
    const res = await cloud.openapi.security.msgSecCheck({ content: text });
    const errCode = res && typeof res.errCode === "number" ? res.errCode : 0;
    if (errCode !== 0) {
      throw new Error("内容含违规信息");
    }
  } catch {
    throw new Error("内容含违规信息");
  }
}

function contentTypeFromFileId(fileId) {
  const s = String(fileId || "").toLowerCase();
  if (s.endsWith(".png")) return "image/png";
  if (s.endsWith(".webp")) return "image/webp";
  if (s.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

async function secCheckImageFileId(fileId) {
  const fid = String(fileId || "").trim();
  if (!fid) return;
  try {
    const dl = await cloud.downloadFile({ fileID: fid });
    const media = dl && dl.fileContent ? dl.fileContent : null;
    if (!media) {
      throw new Error("图片检测失败");
    }
    const res = await cloud.openapi.security.imgSecCheck({
      media: {
        contentType: contentTypeFromFileId(fid),
        value: media
      }
    });
    const errCode = res && typeof res.errCode === "number" ? res.errCode : 0;
    if (errCode !== 0) {
      throw new Error("图片含违规信息");
    }
  } catch {
    throw new Error("图片含违规信息");
  }
}

function pickFiniteNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function dayKeyFromNowTs(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${dd}`;
}

function dayKeyFromDepartAt(departAt, fallbackTs) {
  const s = String(departAt || "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    return `${m[1]}${m[2]}${m[3]}`;
  }
  return dayKeyFromNowTs(fallbackTs);
}

function parseDepartAtTs(departAt) {
  const s = String(departAt || "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/);
  if (!m) {
    return 0;
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = Number(m[4]);
  const mm = Number(m[5]);
  if (
    !Number.isFinite(y) ||
    !Number.isFinite(mo) ||
    !Number.isFinite(d) ||
    !Number.isFinite(hh) ||
    !Number.isFinite(mm)
  ) {
    return 0;
  }
  const dt = new Date(y, mo - 1, d, hh, mm, 0, 0);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== mo - 1 ||
    dt.getDate() !== d ||
    dt.getHours() !== hh ||
    dt.getMinutes() !== mm
  ) {
    return 0;
  }
  return dt.getTime();
}

/**
 * 生成有规律的行程编号：R + YYYYMMDD + 4位流水号（按天递增）
 * 例如：R20260420-0001
 * @param {import("wx-server-sdk").Database} db
 * @param {number} now
 * @param {string} departAt
 */
async function allocateRideNo(db, now, departAt) {
  const key = dayKeyFromDepartAt(departAt, now);
  const counterId = `ride_${key}`;
  const counters = db.collection("ride_counters");
  let seq = 1;
  try {
    await counters.doc(counterId).set({
      data: {
        _id: counterId,
        day_key: key,
        seq: 1,
        updated_at: now
      }
    });
  } catch (e) {
    await counters.doc(counterId).update({
      data: {
        seq: db.command.inc(1),
        updated_at: now
      }
    });
    const cur = await counters.doc(counterId).get().catch(() => null);
    const row = cur && cur.data ? cur.data : null;
    seq = Number(row && row.seq) || 1;
  }
  return `R${key}-${String(seq).padStart(4, "0")}`;
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, message: "未登录" };
  }

  const payload = event && typeof event === "object" ? event : {};
  const direction = payload.direction === "return" ? "return" : "leave";
  const role = payload.role === "passenger" ? "passenger" : "driver";
  const from = String(payload.from || "").trim().slice(0, 60);
  const to = String(payload.to || "").trim().slice(0, 60);
  const pickup_point = String(payload.pickup_point || "").trim().slice(0, 60);
  const depart_at = String(payload.depart_at || "").trim().slice(0, 32);
  const seats_left = Math.max(0, Math.floor(Number(payload.seats_left) || 0));
  const note = String(payload.note || "").trim().slice(0, 200);
  const price_note = String(payload.price_note || "").trim().slice(0, 120);
  const car_plate = String(payload.car_plate || "").trim().slice(0, 20);
  const car_model = String(payload.car_model || "").trim().slice(0, 30);
  const luggage_note = String(payload.luggage_note || "").trim().slice(0, 40);
  const expected_price = String(payload.expected_price || "").trim().slice(0, 12);

  if (role === "driver" && !car_plate) {
    return { ok: false, message: "请填写车牌号" };
  }

  let vehicle_photo_file_id = String(payload.vehicle_photo_file_id || "").trim();
  if (!vehicle_photo_file_id.startsWith("cloud://")) {
    vehicle_photo_file_id = "";
  }
  if (vehicle_photo_file_id.length > 500) {
    vehicle_photo_file_id = vehicle_photo_file_id.slice(0, 500);
  }
  const vehicle_info_text = String(payload.vehicle_info_text || "").trim().slice(0, 200);

  if (!from || !to || !depart_at || seats_left <= 0) {
    return { ok: false, message: "参数错误" };
  }
  try {
    await secCheckText(from);
    await secCheckText(to);
    await secCheckText(pickup_point);
    await secCheckText(note);
    await secCheckText(price_note);
    await secCheckText(luggage_note);
    if (role === "driver") {
      await secCheckText(vehicle_info_text);
      await secCheckText(car_plate);
      await secCheckText(car_model);
      await secCheckImageFileId(vehicle_photo_file_id);
    } else {
      await secCheckText(expected_price);
    }
  } catch (e) {
    return { ok: false, message: String((e && e.message) || "内容含违规信息") };
  }
  const departAtTs = parseDepartAtTs(depart_at);
  if (!departAtTs) {
    return { ok: false, message: "出发时间格式错误" };
  }
  if (departAtTs <= Date.now() + 30 * 60 * 1000) {
    return { ok: false, message: "出发时间需晚于当前至少 30 分钟" };
  }

  const from_lat = pickFiniteNumber(payload.from_lat);
  const from_lng = pickFiniteNumber(payload.from_lng);
  const pickup_lat = pickFiniteNumber(payload.pickup_lat);
  const pickup_lng = pickFiniteNumber(payload.pickup_lng);
  const to_lat = pickFiniteNumber(payload.to_lat);
  const to_lng = pickFiniteNumber(payload.to_lng);
  if (from_lat == null || from_lng == null || to_lat == null || to_lng == null) {
    return { ok: false, message: "请使用地图选点后再发布" };
  }

  const db = cloud.database();
  const now = Date.now();
  const profileRes = await db.collection("user_profiles").where({ openid }).limit(1).get().catch(() => ({ data: [] }));
  const profile = profileRes && Array.isArray(profileRes.data) && profileRes.data[0] ? profileRes.data[0] : null;
  const blockUntil = Number(profile && profile.publish_block_until) || 0;
  if (blockUntil > now) {
    const d = new Date(blockUntil);
    const pad = (n) => String(n).padStart(2, "0");
    const untilText = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return { ok: false, message: `你已被限制发布，解禁时间：${untilText}` };
  }
  const ride_no = await allocateRideNo(db, now, depart_at);
  const doc = {
    ride_no,
    direction,
    role,
    from,
    to,
    pickup_point,
    depart_at,
    seats_left,
    note,
    price_note,
    car_plate,
    car_model,
    luggage_note,
    expected_price,
    vehicle_photo_file_id: role === "driver" ? vehicle_photo_file_id : "",
    vehicle_info_text: role === "driver" ? vehicle_info_text : "",
    openid,
    status: "active",
    trip_status: "open",
    cancel_reason: "",
    created_at: now,
    updated_at: now
  };
  if (from_lat != null && from_lng != null) {
    doc.from_lat = from_lat;
    doc.from_lng = from_lng;
  }
  if (pickup_lat != null && pickup_lng != null) {
    doc.pickup_lat = pickup_lat;
    doc.pickup_lng = pickup_lng;
  }
  if (to_lat != null && to_lng != null) {
    doc.to_lat = to_lat;
    doc.to_lng = to_lng;
  }

  const res = await db.collection("rides").add({ data: doc });
  return { ok: true, rideId: res && res._id ? String(res._id) : "" };
};

