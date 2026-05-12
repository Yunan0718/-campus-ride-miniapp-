const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

/**
 * @param {{ targetOpenid?: string }} event
 */
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const me = String(OPENID || "").trim();
  const target = String((event && event.targetOpenid) || "").trim();
  if (!me) {
    return { ok: false, message: "未登录" };
  }
  if (!target) {
    return { ok: false, message: "请输入 openid" };
  }

  const adminCol = db.collection("app_admins");
  const mine = await adminCol.where({ openid: me }).limit(1).get();
  const mineRow = mine.data && mine.data[0] ? mine.data[0] : null;
  if (!mineRow || !mineRow.is_super) {
    return { ok: false, message: "仅超级管理员可添加" };
  }

  const exist = await adminCol.where({ openid: target }).limit(1).get();
  if (exist.data && exist.data.length) {
    return { ok: false, message: "该账号已是管理员" };
  }

  await adminCol.add({
    data: {
      openid: target,
      is_super: false,
      created_at: Date.now()
    }
  });
  return { ok: true };
};
