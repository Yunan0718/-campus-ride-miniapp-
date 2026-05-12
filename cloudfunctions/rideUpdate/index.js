const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

function pickFiniteNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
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

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, message: "未登录" };
  }
  const payload = event && typeof event === "object" ? event : {};
  const rideId = String(payload.rideId || "").trim();
  if (!rideId) {
    return { ok: false, message: "缺少 rideId" };
  }
  const patch = payload.patch && typeof payload.patch === "object" ? payload.patch : {};

  const db = cloud.database();
  const docRef = db.collection("rides").doc(rideId);
  const cur = await docRef.get().catch(() => null);
  const row = cur && cur.data ? cur.data : null;
  if (!row || String(row.openid) !== openid) {
    return { ok: false, message: "无权限" };
  }

  const update = { updated_at: Date.now() };
  const allow = [
    "from",
    "pickup_point",
    "to",
    "depart_at",
    "seats_left",
    "note",
    "price_note",
    "car_plate",
    "car_model",
    "luggage_note",
    "expected_price",
    "vehicle_photo_file_id",
    "vehicle_info_text"
  ];

  allow.forEach((k) => {
    if (patch[k] === undefined) return;
    if (k === "vehicle_photo_file_id" && row.role !== "driver") {
      return;
    }
    if (k === "vehicle_info_text" && row.role !== "driver") {
      return;
    }
    if (k === "price_note") update[k] = String(patch[k]).slice(0, 120);
    else if (k === "seats_left") update[k] = Math.max(0, Math.floor(Number(patch[k]) || 0));
    else if (k === "note") update[k] = String(patch[k] || "").slice(0, 200);
    else if (k === "contact_type") return;
    else if (k === "contact_value") return;
    else if (k === "car_plate") update[k] = String(patch[k] || "").trim().slice(0, 20);
    else if (k === "car_model") update[k] = String(patch[k] || "").trim().slice(0, 30);
    else if (k === "luggage_note") update[k] = String(patch[k] || "").trim().slice(0, 40);
    else if (k === "expected_price") update[k] = String(patch[k] || "").trim().slice(0, 12);
    else if (k === "vehicle_info_text") update[k] = String(patch[k] || "").trim().slice(0, 200);
    else if (k === "vehicle_photo_file_id") {
      let s = String(patch[k] || "").trim();
      if (s && !s.startsWith("cloud://")) {
        s = "";
      }
      update[k] = s.slice(0, 500);
    } else update[k] = String(patch[k] || "").trim().slice(0, 60);
  });

  if (update.depart_at !== undefined) {
    const ts = parseDepartAtTs(update.depart_at);
    if (!ts) {
      return { ok: false, message: "出发时间格式错误" };
    }
    if (ts <= Date.now() + 30 * 60 * 1000) {
      return { ok: false, message: "出发时间需晚于当前至少 30 分钟" };
    }
  }
  try {
    if (update.from !== undefined) await secCheckText(update.from);
    if (update.pickup_point !== undefined) await secCheckText(update.pickup_point);
    if (update.to !== undefined) await secCheckText(update.to);
    if (update.note !== undefined) await secCheckText(update.note);
    if (update.price_note !== undefined) await secCheckText(update.price_note);
    if (update.vehicle_info_text !== undefined) await secCheckText(update.vehicle_info_text);
    if (update.luggage_note !== undefined) await secCheckText(update.luggage_note);
    if (update.vehicle_photo_file_id !== undefined && String(update.vehicle_photo_file_id || "").trim()) {
      await secCheckImageFileId(update.vehicle_photo_file_id);
    }
  } catch (e) {
    return { ok: false, message: String((e && e.message) || "内容含违规信息") };
  }

  const coords = ["from_lat", "from_lng", "pickup_lat", "pickup_lng", "to_lat", "to_lng"];
  coords.forEach((k) => {
    if (patch[k] === undefined) return;
    const c = pickFiniteNumber(patch[k]);
    if (c == null) update[k] = db.command.remove();
    else update[k] = c;
  });

  const nextFromLat = update.from_lat === undefined ? row.from_lat : update.from_lat;
  const nextFromLng = update.from_lng === undefined ? row.from_lng : update.from_lng;
  const nextToLat = update.to_lat === undefined ? row.to_lat : update.to_lat;
  const nextToLng = update.to_lng === undefined ? row.to_lng : update.to_lng;
  if (
    !Number.isFinite(Number(nextFromLat)) ||
    !Number.isFinite(Number(nextFromLng)) ||
    !Number.isFinite(Number(nextToLat)) ||
    !Number.isFinite(Number(nextToLng))
  ) {
    return { ok: false, message: "请保留出发地和目的地地图点位" };
  }

  if (row.role === "driver") {
    const nextPlate = update.car_plate !== undefined ? update.car_plate : row.car_plate;
    if (!String(nextPlate || "").trim()) {
      return { ok: false, message: "车牌号不能为空" };
    }
  }

  await docRef.update({ data: update });
  return { ok: true };
};

