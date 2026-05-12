const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

async function assertAdmin(openid) {
  const r = await db.collection("app_admins").where({ openid }).limit(1).get();
  const row = r.data && r.data[0] ? r.data[0] : null;
  return Boolean(row);
}

/**
 * @param {{ certId?: string, status?: string, reviewNote?: string }} event
 */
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

  const payload = event && typeof event === "object" ? event : {};
  const certId = String(payload.certId || "").trim();
  const status = String(payload.status || "").trim();
  const reviewNote = String(payload.reviewNote || "").trim().slice(0, 200);

  if (!certId) {
    return { ok: false, message: "参数错误" };
  }
  if (status !== "approved" && status !== "rejected") {
    return { ok: false, message: "状态无效" };
  }

  const coll = db.collection("student_cert_apps");
  const cur = await coll.doc(certId).get().catch(() => null);
  const row = cur && cur.data ? cur.data : null;
  if (!row) {
    return { ok: false, message: "记录不存在" };
  }
  if (String(row.status || "") !== "pending") {
    return { ok: false, message: "该申请已处理" };
  }

  const now = Date.now();
  await coll.doc(certId).update({
    data: {
      status,
      review_note: reviewNote,
      reviewed_at: now,
      reviewer_openid: me
    }
  });
  return { ok: true };
};
