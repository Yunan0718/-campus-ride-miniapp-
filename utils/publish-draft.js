/**
 * 发布页草稿（本地）：按「离校 leave / 返校 return」分桶；互不覆盖
 */

const STORAGE_KEY = "campus_publish_drafts_v1";
const LEGACY_KEY = "campus_publish_draft_v1";

/**
 * @param {string} direction
 */
function dirKey(direction) {
  return direction === "return" ? "return" : "leave";
}

/**
 * @returns {{ leave: object | null, return: object | null }}
 */
function readBucketRaw() {
  try {
    const raw = wx.getStorageSync(STORAGE_KEY);
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      return {
        leave: raw.leave && typeof raw.leave === "object" ? raw.leave : null,
        return: raw.return && typeof raw.return === "object" ? raw.return : null
      };
    }
  } catch {
    // ignore
  }
  return { leave: null, return: null };
}

/**
 * @param {{ leave: object | null, return: object | null }} b
 */
function writeBucket(b) {
  wx.setStorageSync(STORAGE_KEY, {
    leave: b.leave,
    return: b.return
  });
}

let legacyMigrated = false;

function migrateLegacyIfNeeded() {
  if (legacyMigrated) {
    return;
  }
  try {
    const old = wx.getStorageSync(LEGACY_KEY);
    if (!old || typeof old !== "object") {
      legacyMigrated = true;
      return;
    }
    const bucket = readBucketRaw();
    const k = dirKey(old.direction === "return" ? "return" : "leave");
    if (!bucket[k]) {
      bucket[k] = {
        role: old.role,
        fromIndex: old.fromIndex,
        toIndex: old.toIndex,
        from: typeof old.from === "string" ? old.from : "",
        pickup_point: typeof old.pickup_point === "string" ? old.pickup_point : "",
        to: typeof old.to === "string" ? old.to : "",
        date: old.date || "",
        time: old.time || "",
        seatsLeft: old.seatsLeft,
        note: old.note || "",
        contactValue: old.contactValue || "",
        saved_at: typeof old.saved_at === "number" ? old.saved_at : Date.now()
      };
      writeBucket(bucket);
    }
    wx.removeStorageSync(LEGACY_KEY);
    legacyMigrated = true;
  } catch {
    // 未置 legacyMigrated，下次再尝试迁移
  }
}

/**
 * @param {string} direction
 * @param {object} payload
 */
function saveDraft(direction, payload) {
  migrateLegacyIfNeeded();
  const k = dirKey(direction);
  const bucket = readBucketRaw();
  bucket[k] = {
    role: payload.role,
    from: payload.from || "",
    pickup_point: payload.pickup_point || "",
    to: payload.to || "",
    date: payload.date || "",
    time: payload.time || "",
    seatsLeft: payload.seatsLeft,
    note: payload.note || "",
    contactValue: payload.contactValue || "",
    price_note: typeof payload.price_note === "string" ? payload.price_note : "",
    from_lat: payload.from_lat,
    from_lng: payload.from_lng,
    pickup_lat: payload.pickup_lat,
    pickup_lng: payload.pickup_lng,
    to_lat: payload.to_lat,
    to_lng: payload.to_lng,
    saved_at: Date.now()
  };
  writeBucket(bucket);
}

/**
 * @param {string} direction
 * @returns {object | null}
 */
function loadDraft(direction) {
  migrateLegacyIfNeeded();
  const k = dirKey(direction);
  const bucket = readBucketRaw();
  return bucket[k] || null;
}

/**
 * @param {string} direction
 */
function clearDraft(direction) {
  migrateLegacyIfNeeded();
  const k = dirKey(direction);
  const bucket = readBucketRaw();
  bucket[k] = null;
  writeBucket(bucket);
}

module.exports = {
  saveDraft,
  loadDraft,
  clearDraft
};
