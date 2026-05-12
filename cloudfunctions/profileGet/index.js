const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, message: "未登录" };
  }

  const db = cloud.database();
  const res = await db.collection("user_profiles").where({ openid }).limit(1).get();
  const row = res && res.data && res.data[0] ? res.data[0] : null;
  if (!row) {
    return {
      ok: true,
      profile: { nickname: "", avatarUrl: "" }
    };
  }
  return {
    ok: true,
    profile: {
      nickname: String(row.nickname || ""),
      avatarUrl: String(row.avatarUrl || "")
    }
  };
};

