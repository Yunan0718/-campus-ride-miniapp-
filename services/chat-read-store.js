const KEY = "campus_chat_last_read_v1";

function loadMap() {
  try {
    const raw = wx.getStorageSync(KEY);
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function saveMap(map) {
  wx.setStorageSync(KEY, map);
}

/**
 * @param {string} convId
 */
function getLastReadAt(convId) {
  const id = String(convId || "").trim();
  if (!id) return 0;
  const map = loadMap();
  const v = map[id];
  return typeof v === "number" ? v : 0;
}

/**
 * @param {string} convId
 * @param {number} ts
 */
function markRead(convId, ts) {
  const id = String(convId || "").trim();
  const t = Number(ts);
  if (!id || !Number.isFinite(t) || t <= 0) return;
  const map = loadMap();
  const prev = typeof map[id] === "number" ? map[id] : 0;
  if (t <= prev) return;
  map[id] = t;
  saveMap(map);
}

function clearAll() {
  try {
    wx.removeStorageSync(KEY);
  } catch {}
}

module.exports = {
  getLastReadAt,
  markRead,
  clearAll
};

