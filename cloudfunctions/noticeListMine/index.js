const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/**
 * 当前用户的系统通知列表（服务端查询，避免客户端 DB 超时）
 */
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, list: [] };
  }
  const db = cloud.database();
  const res = await db
    .collection("system_notices")
    .where({ target_openid: openid })
    .orderBy("created_at", "desc")
    .limit(100)
    .get()
    .catch(() => ({ data: [] }));
  const rows = Array.isArray(res.data) ? res.data : [];
  return { ok: true, list: rows };
};
