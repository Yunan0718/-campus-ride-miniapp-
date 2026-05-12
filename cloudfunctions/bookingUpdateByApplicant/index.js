const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, message: "未登录" };
  const payload = event && typeof event === "object" ? event : {};
  const applicationId = String(payload.applicationId || "").trim();
  const seats = Math.max(1, Math.min(6, Math.floor(Number(payload.seats) || 1)));
  const note = String(payload.note || "").trim().slice(0, 200);
  if (!applicationId) return { ok: false, message: "参数错误" };
  const db = cloud.database();
  const ref = db.collection("booking_applications").doc(applicationId);
  const cur = await ref.get().catch(() => null);
  const row = cur && cur.data ? cur.data : null;
  if (!row || String(row.applicant_openid || "") !== openid) return { ok: false, message: "无权限" };
  if (String(row.status || "") !== "pending") return { ok: false, message: "仅待处理申请可修改" };
  await ref.update({
    data: {
      seats,
      note,
      updated_at: Date.now()
    }
  });
  return { ok: true };
};

