/**
 * 本地消息中心（模拟通知；真实场景需订阅消息 + 后端）
 */

const STORAGE_KEY = "campus_messages_v1";
const MAX_LEN = 50;

/**
 * @typedef {{ id: string, type: string, title: string, body: string, read: boolean, created_at: number, targetUrl?: string }} LocalMessage
 */

/**
 * @returns {LocalMessage[]}
 */
function listAll() {
  try {
    const raw = wx.getStorageSync(STORAGE_KEY);
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/**
 * @param {{ id?: string, title: string, body?: string, type?: string, targetUrl?: string, created_at?: number }} payload
 */
function pushMessage(payload) {
  const title = String(payload.title || "").trim();
  if (!title) {
    return;
  }
  const list = listAll();
  const sid = payload.id ? String(payload.id) : `msg_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const existing = list.find((m) => String(m.id) === sid);
  const createdAt = Number(payload.created_at) || Date.now();
  if (existing) {
    const next = list.map((m) => {
      if (String(m.id) !== sid) return m;
      return {
        ...m,
        type: payload.type || m.type || "info",
        title,
        body: String(payload.body || "").trim(),
        targetUrl: payload.targetUrl ? String(payload.targetUrl) : m.targetUrl,
        created_at: createdAt
      };
    });
    next.sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));
    wx.setStorageSync(STORAGE_KEY, next.slice(0, MAX_LEN));
    return;
  }
  const row = {
    id: sid,
    type: payload.type || "info",
    title,
    body: String(payload.body || "").trim(),
    read: false,
    created_at: createdAt,
    targetUrl: payload.targetUrl ? String(payload.targetUrl) : ""
  };
  list.unshift(row);
  wx.setStorageSync(STORAGE_KEY, list.slice(0, MAX_LEN));
}

/**
 * @returns {number}
 */
function unreadCount() {
  return listAll().filter((m) => !m.read).length;
}

function markAllRead() {
  const list = listAll().map((m) => ({ ...m, read: true }));
  wx.setStorageSync(STORAGE_KEY, list);
}

/**
 * @param {string} id
 */
function markReadById(id) {
  const sid = String(id || "");
  if (!sid) {
    return false;
  }
  const list = listAll();
  let hit = false;
  const next = list.map((m) => {
    if (m.id === sid && !m.read) {
      hit = true;
      return { ...m, read: true };
    }
    return m;
  });
  if (hit) {
    wx.setStorageSync(STORAGE_KEY, next);
  }
  return hit;
}

module.exports = {
  pushMessage,
  listAll,
  unreadCount,
  markAllRead,
  markReadById
};
