const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

async function removeByWhere(collectionName, where) {
  let removed = 0;
  while (true) {
    const snap = await db.collection(collectionName).where(where).field({ _id: true }).limit(100).get().catch(() => ({ data: [] }));
    const rows = Array.isArray(snap.data) ? snap.data : [];
    if (!rows.length) break;
    await Promise.all(
      rows.map((row) =>
        db
          .collection(collectionName)
          .doc(String(row._id))
          .remove()
          .then(() => {
            removed += 1;
          })
          .catch(() => {})
      )
    );
    if (rows.length < 100) break;
  }
  return removed;
}

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, message: "未登录" };
  }
  const startedAt = Date.now();
  const stats = {};

  stats.user_profiles = await removeByWhere("user_profiles", { openid });
  stats.student_cert_apps = await removeByWhere("student_cert_apps", { openid });
  stats.driver_cert_apps = await removeByWhere("driver_cert_apps", { openid });
  stats.app_admins = await removeByWhere("app_admins", { openid });
  stats.user_blocks_by_blocker = await removeByWhere("user_blocks", { blocker_openid: openid });
  stats.user_blocks_by_blocked = await removeByWhere("user_blocks", { blocked_openid: openid });
  stats.user_reports_by_reporter = await removeByWhere("user_reports", { reporter_openid: openid });
  stats.user_reports_by_target = await removeByWhere("user_reports", { target_openid: openid });
  stats.system_notices = await removeByWhere("system_notices", { target_openid: openid });
  stats.user_favorites = await removeByWhere("user_favorites", { openid });
  stats.user_ratings_by_from = await removeByWhere("user_ratings", { from_openid: openid });
  stats.user_ratings_by_to = await removeByWhere("user_ratings", { to_openid: openid });
  stats.user_chat_read_state = await removeByWhere("user_chat_read_state", { openid });
  stats.block_appeals = await removeByWhere("block_appeals", { openid });
  stats.chat_messages_from = await removeByWhere("chat_messages", { fromOpenid: openid });
  stats.chat_messages_to = await removeByWhere("chat_messages", { toOpenid: openid });
  stats.booking_applications_by_applicant = await removeByWhere("booking_applications", { applicant_openid: openid });
  stats.booking_applications_by_publisher = await removeByWhere("booking_applications", { publisher_openid: openid });
  stats.rides = await removeByWhere("rides", { openid });
  stats.chat_conversations = await removeByWhere("chat_conversations", {
    participants: _.all([openid])
  });

  const totalRemoved = Object.keys(stats).reduce((sum, k) => sum + Number(stats[k] || 0), 0);
  await db.collection("delete_audit_logs").add({
    data: {
      openid,
      total_removed: totalRemoved,
      stats,
      created_at: startedAt,
      finished_at: Date.now()
    }
  }).catch(() => {});

  return { ok: true, totalRemoved, stats };
};

