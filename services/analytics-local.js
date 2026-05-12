/**
 * 本地行为日志（可日后对接上报；当前仅 Storage 环形缓冲）
 */

const KEY = "campus_analytics_events_v1";
const MAX = 100;

/**
 * @param {string} name
 * @param {object} [payload]
 */
function track(name, payload) {
  let list = [];
  try {
    const raw = wx.getStorageSync(KEY);
    if (Array.isArray(raw)) {
      list = raw;
    }
  } catch {
    list = [];
  }
  list.push({
    name: String(name || "event"),
    payload: payload && typeof payload === "object" ? payload : {},
    ts: Date.now()
  });
  wx.setStorageSync(KEY, list.slice(-MAX));
}

module.exports = {
  track
};
