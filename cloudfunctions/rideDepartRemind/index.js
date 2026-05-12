const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/** 出发前约 45–75 分钟窗口内触发一次（与 subscribeNotify 去重配合） */
const MIN_AHEAD_MS = 45 * 60 * 1000;
const MAX_AHEAD_MS = 75 * 60 * 1000;

/**
 * @param {string} departAt
 */
function parseDepartMs(departAt) {
  const normalized = String(departAt || "").replace(/-/g, "/");
  const t = Date.parse(normalized);
  return Number.isNaN(t) ? 0 : t;
}

exports.main = async () => {
  const db = cloud.database();
  const now = Date.now();
  const ridesRes = await db
    .collection("rides")
    .where({
      status: "active",
      trip_status: db.command.in(["open", "full"])
    })
    .get()
    .catch(() => ({ data: [] }));
  const rows = Array.isArray(ridesRes.data) ? ridesRes.data : [];
  let attempts = 0;

  for (const ride of rows) {
    const rideId = ride && ride._id ? String(ride._id) : "";
    if (!rideId) {
      continue;
    }
    const t = parseDepartMs(ride.depart_at);
    if (!t) {
      continue;
    }
    const ahead = t - now;
    if (ahead < MIN_AHEAD_MS || ahead > MAX_AHEAD_MS) {
      continue;
    }

    const targets = new Set();
    const pub = String(ride.openid || "").trim();
    if (pub) {
      targets.add(pub);
    }
    const appsRes = await db
      .collection("booking_applications")
      .where({
        ride_id: rideId,
        status: "accepted"
      })
      .get()
      .catch(() => ({ data: [] }));
    const apps = Array.isArray(appsRes.data) ? appsRes.data : [];
    apps.forEach((a) => {
      const o = String(a && a.applicant_openid ? a.applicant_openid : "").trim();
      if (o) {
        targets.add(o);
      }
    });

    for (const oid of targets) {
      attempts += 1;
      try {
        await cloud.callFunction({
          name: "subscribeNotify",
          data: {
            kind: "depart_soon",
            rideId,
            touser: oid
          }
        });
      } catch (err) {
      }
    }
  }

  return { ok: true, attempts };
};
