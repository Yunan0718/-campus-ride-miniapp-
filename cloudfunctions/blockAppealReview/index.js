const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

async function removeByWhere(db, collectionName, where) {
  let removed = 0;
  while (true) {
    const snap = await db
      .collection(collectionName)
      .where(where)
      .field({ _id: true })
      .limit(100)
      .get()
      .catch(() => ({ data: [] }));
    const rows = Array.isArray(snap.data) ? snap.data : [];
    if (!rows.length) break;
    await Promise.all(
      rows.map((row) =>
        db
          .collection(collectionName)
          .doc(String(row._id || ""))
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

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const reviewer = String(OPENID || "").trim();
  if (!reviewer) return { ok: false, message: "未登录" };
  const payload = event && typeof event === "object" ? event : {};
  const appealId = String(payload.appealId || "").trim();
  const result = String(payload.result || "").trim() === "approved" ? "approved" : "rejected";
  const reviewNote = String(payload.reviewNote || "").trim().slice(0, 200);
  if (!appealId || !reviewNote) return { ok: false, message: "参数错误" };
  const db = cloud.database();
  const chk = await db.collection("app_admins").where({ openid: reviewer }).limit(1).get().catch(() => ({ data: [] }));
  if (!Array.isArray(chk.data) || !chk.data.length) return { ok: false, message: "无权限" };
  const ref = db.collection("block_appeals").doc(appealId);
  const cur = await ref.get().catch(() => null);
  const row = cur && cur.data ? cur.data : null;
  if (!row || String(row.status || "") !== "pending") return { ok: false, message: "记录不存在或已处理" };
  const targetOpenid = String(row.openid || "").trim();
  if (!targetOpenid) return { ok: false, message: "申诉人无效" };

  if (result === "approved") {
    await removeByWhere(db, "user_blocks", { blocked_openid: targetOpenid });
  }

  await ref.update({
    data: {
      status: result,
      review_note: reviewNote,
      reviewed_by: reviewer,
      reviewed_at: Date.now()
    }
  });
  await db.collection("system_notices").add({
    data: {
      type: "block_appeal_result",
      target_openid: targetOpenid,
      from_openid: reviewer,
      title: result === "approved" ? "拉黑申诉已通过" : "拉黑申诉未通过",
      body: reviewNote,
      target_url: "/pages/settings/settings",
      created_at: Date.now()
    }
  }).catch(() => {});
  return { ok: true };
};

