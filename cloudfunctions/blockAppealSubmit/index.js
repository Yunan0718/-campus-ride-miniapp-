const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, message: "未登录" };
  const payload = event && typeof event === "object" ? event : {};
  const detail = String(payload.detail || "").trim().slice(0, 500);
  if (detail.length < 5) return { ok: false, message: "请至少填写 5 个字" };
  const db = cloud.database();
  await db.collection("block_appeals").add({
    data: { openid, detail, status: "pending", created_at: Date.now() }
  });
  return { ok: true };
};

