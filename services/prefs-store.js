/**
 * 收藏与黑名单（本地）
 */

const KEY_FAV = "campus_favorite_ride_ids_v1";
const KEY_BLK = "campus_blacklist_openids_v1";

/**
 * @returns {string[]}
 */
function getFavoriteIds() {
  try {
    const raw = wx.getStorageSync(KEY_FAV);
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveFavoriteIds(ids) {
  wx.setStorageSync(KEY_FAV, ids);
}

/**
 * @param {string} rideId
 */
function toggleFavorite(rideId) {
  const id = String(rideId || "");
  if (!id) {
    return false;
  }
  const list = getFavoriteIds();
  const idx = list.indexOf(id);
  if (idx >= 0) {
    list.splice(idx, 1);
    saveFavoriteIds(list);
    if (wx.cloud && typeof wx.cloud.callFunction === "function") {
      wx.cloud.callFunction({ name: "favoriteToggle", data: { rideId: id, on: false } }).catch(() => {});
    }
    return false;
  }
  list.unshift(id);
  saveFavoriteIds(list.slice(0, 200));
  if (wx.cloud && typeof wx.cloud.callFunction === "function") {
    wx.cloud.callFunction({ name: "favoriteToggle", data: { rideId: id, on: true } }).catch(() => {});
  }
  return true;
}

/**
 * @param {string} rideId
 */
function isFavorite(rideId) {
  return getFavoriteIds().includes(String(rideId));
}

/**
 * @returns {string[]}
 */
function getBlacklist() {
  try {
    const raw = wx.getStorageSync(KEY_BLK);
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveBlacklist(ids) {
  wx.setStorageSync(KEY_BLK, ids.slice(0, 200));
}

/**
 * @param {string} openid
 */
function addBlacklist(openid) {
  const oid = String(openid || "");
  if (!oid) {
    return;
  }
  const list = getBlacklist().filter((x) => x !== oid);
  list.push(oid);
  saveBlacklist(list);
}

/**
 * @param {string} openid
 */
function removeBlacklist(openid) {
  const oid = String(openid || "");
  saveBlacklist(getBlacklist().filter((x) => x !== oid));
}

/**
 * @param {string} openid
 */
function isBlacklisted(openid) {
  return getBlacklist().includes(String(openid));
}

function syncFavoritesFromCloud() {
  if (!wx.cloud || typeof wx.cloud.callFunction !== "function") {
    return Promise.resolve(getFavoriteIds());
  }
  return wx.cloud
    .callFunction({ name: "favoriteList", data: {} })
    .then((res) => {
      const out = res && res.result ? res.result : {};
      const list = Array.isArray(out.list) ? out.list.map((x) => String(x || "").trim()).filter(Boolean) : [];
      if (list.length) {
        saveFavoriteIds(list.slice(0, 200));
      }
      return getFavoriteIds();
    })
    .catch(() => getFavoriteIds());
}

module.exports = {
  getFavoriteIds,
  toggleFavorite,
  isFavorite,
  getBlacklist,
  addBlacklist,
  removeBlacklist,
  isBlacklisted,
  syncFavoritesFromCloud
};
