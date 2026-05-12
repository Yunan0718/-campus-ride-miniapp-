const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, message: "未登录", list: [] };
  const db = cloud.database();
  const chk = await db.collection("app_admins").where({ openid }).limit(1).get().catch(() => ({ data: [] }));
  if (!Array.isArray(chk.data) || !chk.data.length) return { ok: false, message: "无权限", list: [] };
  const res = await db
    .collection("block_appeals")
    .where({ status: "pending" })
    .orderBy("created_at", "desc")
    .limit(200)
    .get()
    .catch(() => ({ data: [] }));
  const rows = Array.isArray(res.data) ? res.data : [];
  return {
    ok: true,
    list: rows.map((x) => ({
      id: String(x._id || ""),
      openid: String(x.openid || ""),
      detail: String(x.detail || ""),
      status: String(x.status || "pending"),
      created_at: Number(x.created_at || 0)
    }))
  };
};

