const authStore = require("./auth-store.js");

/** 云函数拉取超时（毫秒），略大于客户端默认 DB 超时 */
const CF_TIMEOUT_MS = 20000;

function getDb() {
  if (!wx.cloud || typeof wx.cloud.database !== "function") {
    return null;
  }
  return wx.cloud.database();
}

/**
 * 客户端直连兜底：无 orderBy，减少索引要求；本地按时间排序
 * @returns {Promise<Array<{ id: string, title: string, body: string, type: string, targetUrl: string, created_at: number }>>}
 */
function listMineClientFallback() {
  const db = getDb();
  const oid = String(authStore.getOpenid() || "").trim();
  if (!db || !oid) {
    return Promise.resolve([]);
  }
  return db
    .collection("system_notices")
    .where({ target_openid: oid })
    .limit(100)
    .get()
    .then((res) => {
      const rows = Array.isArray(res && res.data) ? res.data : [];
      rows.sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));
      return rows.map((x) => ({
        id: `cloud_notice_${String(x._id || "")}`,
        title: String(x.title || "系统通知"),
        body: String(x.body || ""),
        type: "notice",
        targetUrl: String(x.target_url || ""),
        created_at: Number(x.created_at) || Date.now()
      }));
    })
    .catch(() => []);
}

function listMine() {
  const oid = String(authStore.getOpenid() || "").trim();
  if (!oid) {
    return Promise.resolve([]);
  }
  if (!wx.cloud || typeof wx.cloud.callFunction !== "function") {
    return listMineClientFallback();
  }
  return wx.cloud
    .callFunction({
      name: "noticeListMine",
      data: {},
      timeout: CF_TIMEOUT_MS
    })
    .then((res) => {
      const out = res && res.result ? res.result : {};
      if (!out.ok || !Array.isArray(out.list)) {
        return listMineClientFallback();
      }
      return out.list.map((x) => ({
        id: `cloud_notice_${String(x._id || "")}`,
        title: String(x.title || "系统通知"),
        body: String(x.body || ""),
        type: "notice",
        targetUrl: String(x.target_url || ""),
        created_at: Number(x.created_at) || Date.now()
      }));
    })
    .catch(() => listMineClientFallback());
}

module.exports = {
  listMine
};
