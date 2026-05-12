const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, message: "未登录" };
  const payload = event && typeof event === "object" ? event : {};
  const rideId = String(payload.rideId || "").trim();
  const on = Boolean(payload.on);
  if (!rideId) return { ok: false, message: "参数错误" };
  const db = cloud.database();
  const id = `fav__${openid}__${rideId}`;
  if (on) {
    await db.collection("user_favorites").doc(id).set({
      data: { _id: id, openid, ride_id: rideId, created_at: Date.now() }
    }).catch(() => {});
  } else {
    await db.collection("user_favorites").doc(id).remove().catch(() => {});
  }
  return { ok: true };
};

