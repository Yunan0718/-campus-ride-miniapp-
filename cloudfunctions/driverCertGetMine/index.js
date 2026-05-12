const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, message: "未登录" };
  }

  const res = await db
    .collection("driver_cert_apps")
    .where({ openid })
    .limit(30)
    .get()
    .catch(() => ({ data: [] }));

  const list = Array.isArray(res.data) ? res.data.slice() : [];
  list.sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
  const row = list[0] || null;
  if (!row) {
    return { ok: true, record: null };
  }

  return {
    ok: true,
    record: {
      id: String(row._id || ""),
      openid: String(row.openid || ""),
      real_name: String(row.real_name || ""),
      id_card_file_id: String(row.id_card_file_id || ""),
      driver_license_no: String(row.driver_license_no || ""),
      driver_license_file_id: String(row.driver_license_file_id || ""),
      vehicle_license_file_id: String(row.vehicle_license_file_id || ""),
      status: String(row.status || "pending"),
      review_note: String(row.review_note || ""),
      created_at: Number(row.created_at) || 0
    }
  };
};

