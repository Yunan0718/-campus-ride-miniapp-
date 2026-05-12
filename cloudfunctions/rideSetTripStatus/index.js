const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, message: "未登录" };

  const payload = event && typeof event === "object" ? event : {};
  const rideId = String(payload.rideId || "").trim();
  const tripStatus = String(payload.tripStatus || "").trim();
  const cancelReason = String(payload.cancelReason || "").trim().slice(0, 60);
  if (!rideId) return { ok: false, message: "缺少 rideId" };

  const allowed = ["open", "full", "cancelled", "completed"];
  if (!allowed.includes(tripStatus)) return { ok: false, message: "参数错误" };

  const db = cloud.database();
  const docRef = db.collection("rides").doc(rideId);
  const cur = await docRef.get().catch(() => null);
  const row = cur && cur.data ? cur.data : null;
  if (!row || String(row.openid) !== openid) return { ok: false, message: "无权限" };
  if (String(row.status) !== "active") return { ok: false, message: "行程不可操作" };

  const update = { updated_at: Date.now() };

  if (tripStatus === "full") {
    if (row.trip_status === "cancelled" || row.trip_status === "completed") {
      return { ok: false, message: "行程已结束" };
    }
    update.trip_status = "full";
    update.seats_left = 0;
  } else if (tripStatus === "open") {
    if (row.trip_status !== "full") return { ok: false, message: "当前不是满员状态" };
    update.trip_status = "open";
    update.seats_left = Math.max(1, Math.floor(Number(row.seats_before_full) || 1));
    update.seats_before_full = db.command.remove();
  } else if (tripStatus === "completed") {
    update.trip_status = "completed";
    update.status = "inactive";
  } else if (tripStatus === "cancelled") {
    update.trip_status = "cancelled";
    update.cancel_reason = cancelReason || "行程取消";
    update.status = "inactive";
  }

  await docRef.update({ data: update });
  return { ok: true };
};

