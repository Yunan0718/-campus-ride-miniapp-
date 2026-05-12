const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, message: "未登录" };
  }

  const payload = event && typeof event === "object" ? event : {};
  const applicationId = String(payload.applicationId || "").trim();
  if (!applicationId) {
    return { ok: false, message: "参数错误" };
  }

  const db = cloud.database();
  const appRef = db.collection("booking_applications").doc(applicationId);
  const cur = await appRef.get().catch(() => null);
  const row = cur && cur.data ? cur.data : null;
  if (!row) {
    return { ok: false, message: "记录不存在" };
  }
  if (String(row.applicant_openid) !== openid) {
    return { ok: false, message: "无权限" };
  }
  if (String(row.status) !== "pending") {
    return { ok: false, message: "当前状态不可撤销" };
  }

  const now = Date.now();
  await appRef.update({
    data: {
      status: "cancelled_by_applicant",
      resolved_at: now,
      updated_at: now
    }
  });

  return { ok: true };
};
