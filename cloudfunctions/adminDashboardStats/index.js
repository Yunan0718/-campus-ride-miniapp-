const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, message: "未登录" };
  const db = cloud.database();
  const chk = await db.collection("app_admins").where({ openid }).limit(1).get().catch(() => ({ data: [] }));
  if (!Array.isArray(chk.data) || !chk.data.length) return { ok: false, message: "无权限" };
  const [users, rides, reportsPending, reportsReviewed] = await Promise.all([
    db.collection("user_profiles").count().catch(() => ({ total: 0 })),
    db.collection("rides").count().catch(() => ({ total: 0 })),
    db.collection("user_reports").where({ reviewed: false }).count().catch(() => ({ total: 0 })),
    db.collection("user_reports").where({ reviewed: true }).count().catch(() => ({ total: 0 }))
  ]);
  return {
    ok: true,
    stats: {
      users: Number(users.total || 0),
      rides: Number(rides.total || 0),
      reportsPending: Number(reportsPending.total || 0),
      reportsReviewed: Number(reportsReviewed.total || 0)
    }
  };
};

