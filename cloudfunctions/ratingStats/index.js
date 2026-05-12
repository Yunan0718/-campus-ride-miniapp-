const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const caller = String(OPENID || "").trim();
  if (!caller) {
    return { ok: false, message: "未登录" };
  }
  const payload = event && typeof event === "object" ? event : {};
  const toOpenid = String(payload.openid || "").trim();
  if (!toOpenid) {
    return { ok: false, message: "参数错误" };
  }
  const db = cloud.database();
  const res = await db
    .collection("user_ratings")
    .where({ to_openid: toOpenid })
    .limit(1000)
    .get()
    .catch(() => ({ data: [] }));
  const rows = Array.isArray(res.data) ? res.data : [];
  if (!rows.length) {
    return { ok: true, stats: { count: 0, avg: 0, goodRate: 0 } };
  }
  const count = rows.length;
  const sum = rows.reduce((acc, x) => acc + Math.min(5, Math.max(1, Number(x.stars) || 0)), 0);
  const good = rows.filter((x) => Number(x.stars) >= 4).length;
  return {
    ok: true,
    stats: {
      count,
      avg: Math.round((sum / count) * 10) / 10,
      goodRate: Math.round((good / count) * 100)
    }
  };
};

