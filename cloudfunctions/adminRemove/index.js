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
    return { ok: false, message: "参数错误" };
  }

  const adminCol = db.collection("app_admins");
  const mine = await adminCol.where({ openid: me }).limit(1).get();
  const mineRow = mine.data && mine.data[0] ? mine.data[0] : null;
  if (!mineRow || !mineRow.is_super) {
    return { ok: false, message: "仅超级管理员可移除" };
  }

  const targetRes = await adminCol.where({ openid: target }).limit(1).get();
  const targetRow = targetRes.data && targetRes.data[0] ? targetRes.data[0] : null;
  if (!targetRow) {
    return { ok: false, message: "该账号不是管理员" };
  }
  if (targetRow.is_super) {
    const supers = await adminCol.where({ is_super: true }).limit(100).get();
    const n = Array.isArray(supers.data) ? supers.data.length : 0;
    if (n <= 1) {
      return { ok: false, message: "不可移除唯一超级管理员" };
    }
  }

  const docId = String(targetRow._id || "");
  if (!docId) {
    return { ok: false, message: "数据异常" };
  }
  await adminCol.doc(docId).remove();
  return { ok: true };
};
