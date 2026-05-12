const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

async function assertAdmin(openid) {
  const r = await db.collection("app_admins").where({ openid }).limit(1).get();
  const row = r.data && r.data[0] ? r.data[0] : null;
  return Boolean(row);
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const me = String(OPENID || "").trim();
  if (!me) {
    return { ok: false, message: "未登录" };
  }
  const okAdmin = await assertAdmin(me);
  if (!okAdmin) {
    return { ok: false, message: "无权限" };
  }

  const mode = String((event && event.mode) || "pending").trim();
  const reviewed = mode === "reviewed";
  const limit = reviewed ? 100 : 50;

  const res = await db
    .collection("user_reports")
    .where({ reviewed })
    .limit(limit)
    .get()
    .catch(() => ({ data: [] }));

  const rows = Array.isArray(res.data) ? res.data.slice() : [];
  rows.sort((a, b) =>
    reviewed
      ? (Number(b.reviewed_at) || 0) - (Number(a.reviewed_at) || 0)
      : (Number(a.created_at) || 0) - (Number(b.created_at) || 0)
  );
  const rideIds = Array.from(
    new Set(rows.map((row) => String(row.ride_id || "").trim()).filter((x) => Boolean(x)))
  );
  /** @type {Record<string, { ride_no?: string, from?: string, to?: string }>} */
  const rideMap = {};
  if (rideIds.length) {
    try {
      const rideRes = await db
        .collection("rides")
        .where({ _id: db.command.in(rideIds) })
        .limit(200)
        .get();
      const rideRows = Array.isArray(rideRes.data) ? rideRes.data : [];
      rideRows.forEach((r) => {
        const id = String(r._id || "").trim();
        if (!id) return;
        rideMap[id] = {
          ride_no: String(r.ride_no || "").trim(),
          from: String(r.from || "").trim(),
          to: String(r.to || "").trim()
        };
      });
    } catch (_) {}
  }
  const list = rows.map((row) => {
    const rideId = String(row.ride_id || "");
    const rideMeta = rideMap[rideId] || {};
    return {
      id: String(row._id || ""),
      ride_id: rideId,
      ride_no: String(rideMeta.ride_no || ""),
      ride_from: String(rideMeta.from || ""),
      ride_to: String(rideMeta.to || ""),
      target_openid: String(row.target_openid || ""),
      reporter_openid: String(row.reporter_openid || ""),
      type: String(row.type || ""),
      detail: String(row.detail || ""),
      created_at: Number(row.created_at) || 0,
      reviewed: Boolean(row.reviewed),
      review_result: String(row.review_result || ""),
      review_note: String(row.review_note || ""),
      ride_action: String(row.ride_action || "none"),
      target_action: String(row.target_action || "none"),
      reviewed_at: Number(row.reviewed_at) || 0,
      reviewer_openid: String(row.reviewer_openid || "")
    };
  });

  return { ok: true, list };
};
