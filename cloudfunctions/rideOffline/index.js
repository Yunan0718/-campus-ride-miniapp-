const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/**
 * 发布者将行程下架（status → inactive），首页不再展示。
 */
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

  const db = cloud.database();
  const docRef = db.collection("rides").doc(rideId);
  const cur = await docRef.get().catch(() => null);
  const row = cur && cur.data ? cur.data : null;
  if (!row || String(row.openid) !== openid) {
    return { ok: false, message: "无权限" };
  }
  if (String(row.status) !== "active") {
    return { ok: false, message: "行程不可下架" };
  }

  await docRef.update({
    data: {
      status: "inactive",
      updated_at: Date.now()
    }
  });
  return { ok: true };
};
