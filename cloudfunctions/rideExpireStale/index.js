const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/**
 * @param {string} departAt
 */
function parseDepartMs(departAt) {
  const normalized = String(departAt || "").replace(/-/g, "/");
  const t = Date.parse(normalized);
  return Number.isNaN(t) ? 0 : t;
}

function formatRideLabel(rideId, ride) {
  const row = ride && typeof ride === "object" ? ride : {};
  const rideNo = String(row.ride_no || "").trim();
  if (rideNo) return rideNo;
  const from = String(row.from || "").trim();
  const to = String(row.to || "").trim();
  if (from && to) return `${from}→${to}`;
  const id = String(rideId || "").trim();
  return `行程${id.slice(-6)}`;
}

/**
 * 出发时间已过且仍为 active 的行程：下架并标记为已完成（与手动「完成」一致，首页不再展示）。
 */
exports.main = async () => {
  const db = cloud.database();
  const now = Date.now();
  let updated = 0;
  const res = await db
    .collection("rides")
    .where({ status: "active" })
    .limit(500)
    .get()
    .catch(() => ({ data: [] }));
  const rows = Array.isArray(res.data) ? res.data : [];
  for (const row of rows) {
    const id = row && row._id ? String(row._id) : "";
    if (!id) {
      continue;
    }
    const t = parseDepartMs(row.depart_at);
    if (!t || t >= now) {
      continue;
    }
    await db
      .collection("rides")
      .doc(id)
      .update({
        data: {
          status: "inactive",
          trip_status: "completed",
          updated_at: Date.now()
        }
      })
      .then(() => {
        updated += 1;
      })
      .catch(() => {});
    const targets = new Set([String(row.openid || "").trim()]);
    const rideLabel = formatRideLabel(id, row);
    const apps = await db
      .collection("booking_applications")
      .where({
        ride_id: id,
        status: db.command.in(["accepted", "boarded"])
      })
      .limit(200)
      .get()
      .catch(() => ({ data: [] }));
    (Array.isArray(apps.data) ? apps.data : []).forEach((a) => {
      const oid = String(a.applicant_openid || "").trim();
      if (oid) targets.add(oid);
    });
    await Promise.all(
      Array.from(targets)
        .filter(Boolean)
        .map((oid) =>
          db.collection("system_notices").add({
            data: {
              type: "ride_auto_completed",
              target_openid: oid,
              from_openid: String(row.openid || ""),
              title: "行程已自动结束",
              body: `${rideLabel} 已过出发时间，系统已自动标记为完成`,
              target_url: `/pages/detail/detail?id=${encodeURIComponent(id)}`,
              related_ride_id: id,
              created_at: Date.now()
            }
          }).catch(() => {})
        )
    );
  }

  return { ok: true, updated };
};
