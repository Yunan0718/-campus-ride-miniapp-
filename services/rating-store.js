/**
 * 评价（云端持久化 + 本地兜底）
 */

const KEY = "campus_ratings_v1";
const MAX = 500;

/**
 * @param {{ fromOpenid: string, toOpenid: string, rideId: string, stars: number, comment: string }}
 */
function addRating({ fromOpenid, toOpenid, rideId, stars, comment }) {
  if (String(fromOpenid) === String(toOpenid)) {
    return { ok: false, message: "不能评价自己" };
  }
  const s = Math.min(5, Math.max(1, Math.floor(Number(stars) || 0)));
  if (wx.cloud && typeof wx.cloud.callFunction === "function") {
    return wx.cloud
      .callFunction({
        name: "ratingAdd",
        data: {
          toOpenid,
          rideId,
          stars: s,
          comment
        }
      })
      .then((res) => {
        const out = res && res.result ? res.result : {};
        if (!out.ok) {
          return { ok: false, message: out.message || "提交失败" };
        }
        return { ok: true };
      })
      .catch(() => ({ ok: false, message: "提交失败" }));
  }

  let list = [];
  try {
    const raw = wx.getStorageSync(KEY);
    if (Array.isArray(raw)) list = raw;
  } catch {
    list = [];
  }
  const dup = list.some((x) => x.from_openid === fromOpenid && x.to_openid === toOpenid && x.ride_id === rideId);
  if (dup) return Promise.resolve({ ok: false, message: "该行程已评价过对方" });
  list.unshift({
    id: `rate_${Date.now()}`,
    from_openid: fromOpenid,
    to_openid: toOpenid,
    ride_id: rideId,
    stars: s,
    comment: String(comment || "").trim().slice(0, 300),
    created_at: Date.now()
  });
  wx.setStorageSync(KEY, list.slice(0, MAX));
  return Promise.resolve({ ok: true });
}

/**
 * @param {string} openid
 */
function statsForUser(openid) {
  const oid = String(openid);
  if (wx.cloud && typeof wx.cloud.callFunction === "function") {
    return wx.cloud
      .callFunction({
        name: "ratingStats",
        data: { openid: oid }
      })
      .then((res) => {
        const out = res && res.result ? res.result : {};
        if (out.ok && out.stats) {
          return out.stats;
        }
        return { count: 0, avg: 0, goodRate: 0 };
      })
      .catch(() => ({ count: 0, avg: 0, goodRate: 0 }));
  }
  let list = [];
  try {
    const raw = wx.getStorageSync(KEY);
    if (Array.isArray(raw)) {
      list = raw;
    }
  } catch {
    list = [];
  }
  const received = list.filter((x) => x.to_openid === oid);
  if (!received.length) return Promise.resolve({ count: 0, avg: 0, goodRate: 0 });
  const sum = received.reduce((a, x) => a + x.stars, 0);
  const avg = sum / received.length;
  const good = received.filter((x) => x.stars >= 4).length;
  return Promise.resolve({
    count: received.length,
    avg: Math.round(avg * 10) / 10,
    goodRate: Math.round((good / received.length) * 100)
  });
}

module.exports = {
  addRating,
  statsForUser
};
