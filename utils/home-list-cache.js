/**
 * 首页行程列表短时缓存（减轻重复读 Storage / 后续接接口时可减少请求）
 */

const CACHE_KEY = "campus_home_list_cache_v1";
const TTL_MS = 5 * 60 * 1000;

/**
 * @param {string} filtersKey
 * @returns {Array<object> | null}
 */
function read(filtersKey) {
  try {
    const raw = wx.getStorageSync(CACHE_KEY);
    if (!raw || typeof raw !== "object") {
      return null;
    }
    if (typeof raw.ts !== "number" || Date.now() - raw.ts > TTL_MS) {
      return null;
    }
    if (raw.filtersKey !== filtersKey) {
      return null;
    }
    if (!Array.isArray(raw.rides)) {
      return null;
    }
    return raw.rides;
  } catch {
    return null;
  }
}

/**
 * @param {string} filtersKey
 * @param {Array<object>} rides
 */
function write(filtersKey, rides) {
  wx.setStorageSync(CACHE_KEY, {
    ts: Date.now(),
    filtersKey,
    rides
  });
}

function clear() {
  try {
    wx.removeStorageSync(CACHE_KEY);
  } catch {
    // ignore
  }
}

module.exports = {
  CACHE_KEY,
  TTL_MS,
  read,
  write,
  clear
};
