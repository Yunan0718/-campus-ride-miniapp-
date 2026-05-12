const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, message: "未登录" };

  const payload = event && typeof event === "object" ? event : {};
  const rideId = String(payload.rideId || "").trim();
  if (!rideId) return { ok: false, message: "缺少 rideId" };

  const db = cloud.database();
  const docRef = db.collection("rides").doc(rideId);
  const cur = await docRef.get().catch(() => null);
  const row = cur && cur.data ? cur.data : null;
  if (!row || String(row.openid) !== openid) return { ok: false, message: "无权限" };

  await docRef.remove();
  return { ok: true };
};

