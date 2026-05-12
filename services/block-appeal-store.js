const { callFunction } = require("./cloud-fn.js");

function listPending() {
  return callFunction("blockAppealListPending", {}).then((r) => {
    if (!r || !r.ok || !Array.isArray(r.list)) return [];
    return r.list.map((x) => ({
      id: String(x.id || ""),
      openid: String(x.openid || ""),
      detail: String(x.detail || ""),
      status: String(x.status || "pending"),
      created_at: Number(x.created_at || 0)
    }));
  });
}

function review(appealId, result, reviewNote) {
  return callFunction("blockAppealReview", {
    appealId: String(appealId || "").trim(),
    result: result === "approved" ? "approved" : "rejected",
    reviewNote: String(reviewNote || "").trim().slice(0, 200)
  }).then((r) => ({ ok: Boolean(r && r.ok), message: String((r && r.message) || "") }));
}

function listReviewed() {
  return callFunction("blockAppealListReviewed", {}).then((r) => {
    if (!r || !r.ok || !Array.isArray(r.list)) return [];
    return r.list.map((x) => ({
      id: String(x.id || ""),
      openid: String(x.openid || ""),
      detail: String(x.detail || ""),
      status: String(x.status || ""),
      review_note: String(x.review_note || ""),
      reviewed_by: String(x.reviewed_by || ""),
      created_at: Number(x.created_at || 0),
      reviewed_at: Number(x.reviewed_at || 0)
    }));
  });
}

module.exports = {
  listPending,
  review,
  listReviewed
};

