/**
 * 行程留言（本地；多端互通需后端）
 */

const KEY_PREFIX = "campus_ride_chat_";

/**
 * @param {string} rideId
 * @returns {Array<{ id: string, openid: string, text: string, created_at: number }>}
 */
function listMessages(rideId) {
  const rid = String(rideId || "");
  if (!rid) {
    return [];
  }
  try {
    const raw = wx.getStorageSync(KEY_PREFIX + rid);
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/**
 * @param {string} rideId
 * @param {string} openid
 * @param {string} text
 */
function appendMessage(rideId, openid, text) {
  const rid = String(rideId || "");
  const t = String(text || "").trim().slice(0, 500);
  if (!rid || !t) {
    return { ok: false, message: "请输入内容" };
  }
  const list = listMessages(rid);
  list.push({
    id: `msg_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    openid: String(openid),
    text: t,
    created_at: Date.now()
  });
  const next = list.slice(-100);
  wx.setStorageSync(KEY_PREFIX + rid, next);
  return { ok: true };
}

module.exports = {
  listMessages,
  appendMessage
};
