const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, list: [] };
  const db = cloud.database();
  const res = await db
    .collection("user_favorites")
    .where({ openid })
    .limit(500)
    .get()
    .catch(() => ({ data: [] }));
  const rows = Array.isArray(res.data) ? res.data : [];
  rows.sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));
  return { ok: true, list: rows.map((x) => String(x.ride_id || "").trim()).filter(Boolean) };
};

