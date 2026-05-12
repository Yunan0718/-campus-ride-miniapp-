const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

/**
 * 管理员列表查询。
 * 当 app_admins 为空时返回 needs_init=true，由运维预置管理员账号。
 */
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const me = String(OPENID || "").trim();
  if (!me) {
    return { ok: false, message: "未登录" };
  }

  const coll = db.collection("app_admins");
  try {
    const cnt = await coll.count();
    const total = Number(cnt.total) || 0;
    if (total === 0) {
      return {
        ok: true,
        bootstrapped: false,
        needs_init: true,
        admins: [],
        is_admin: false,
        is_super_admin: false
      };
    }
  } catch (e) {
    return { ok: false, message: String((e && e.message) || "初始化失败") };
  }

  const all = await coll.limit(100).get();
  const rows = Array.isArray(all.data) ? all.data : [];
  const admins = rows.map((r) => ({
    openid: String(r.openid || ""),
    is_super: Boolean(r.is_super)
  }));
  const mine = admins.find((a) => a.openid === me);
  if (!mine) {
    return {
      ok: true,
      bootstrapped: false,
      needs_init: false,
      admins: [],
      is_admin: false,
      is_super_admin: false
    };
  }
  return {
    ok: true,
    bootstrapped: false,
    needs_init: false,
    admins,
    is_admin: Boolean(mine),
    is_super_admin: Boolean(mine && mine.is_super)
  };
};
