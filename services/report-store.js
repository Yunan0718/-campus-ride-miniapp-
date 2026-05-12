/**
 * 举报记录（云集合 user_reports）
 */

const { callFunction } = require("./cloud-fn.js");

/**
 * @param {number} ts
 */
function formatSubmitTime(ts) {
  const n = Number(ts) || 0;
  if (!n) {
    return "—";
  }
  try {
    return new Date(n).toLocaleString();
  } catch {
    return "—";
  }
}

/**
 * @param {{ rideId: string, targetOpenid: string, reporterOpenid: string, type: string, detail: string }}
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
function addReport({ rideId, targetOpenid, reporterOpenid, type, detail }) {
  const rid = String(rideId || "").trim();
  const tid = String(targetOpenid || "").trim();
  const rep = String(reporterOpenid || "").trim();
  if (!rid || !tid || !rep) {
    return Promise.resolve({ ok: false, message: "参数错误" });
  }
  if (tid === rep) {
    return Promise.resolve({ ok: false, message: "参数无效" });
  }
  return callFunction("reportSubmit", {
    rideId: rid,
    targetOpenid: tid,
    type: String(type || "其他").trim().slice(0, 32),
    detail: String(detail || "").trim().slice(0, 500)
  }).then((r) => {
    if (r && r.ok) {
      return { ok: true };
    }
    return { ok: false, message: String((r && r.message) || "提交失败") };
  });
}

/**
 * @returns {Promise<{
 *   id: string,
 *   ride_id: string,
 *   ride_no: string,
 *   ride_from: string,
 *   ride_to: string,
 *   target_openid: string,
 *   reporter_openid: string,
 *   type: string,
 *   detail: string,
 *   created_at: number,
 *   submitTimeText: string
 * }[]>}
 */
function listPendingReview() {
  return callFunction("reportListPending", { mode: "pending" }).then((r) => {
    if (!r || !r.ok || !Array.isArray(r.list)) {
      return [];
    }
    return r.list.map((row) => {
      const created_at = Number(row.created_at) || 0;
      return {
        id: String(row.id || ""),
        ride_id: String(row.ride_id || ""),
        ride_no: String(row.ride_no || ""),
        ride_from: String(row.ride_from || ""),
        ride_to: String(row.ride_to || ""),
        target_openid: String(row.target_openid || ""),
        reporter_openid: String(row.reporter_openid || ""),
        type: String(row.type || ""),
        detail: String(row.detail || "").trim() || "（无补充说明）",
        created_at,
        submitTimeText: formatSubmitTime(created_at)
      };
    });
  });
}

/**
 * @returns {Promise<{
 *   id: string,
 *   ride_id: string,
 *   ride_no: string,
 *   ride_from: string,
 *   ride_to: string,
 *   target_openid: string,
 *   reporter_openid: string,
 *   type: string,
 *   detail: string,
 *   review_result: string,
 *   review_note: string,
 *   ride_action: string,
 *   target_action: string,
 *   reviewed_at: number,
 *   reviewedAtText: string,
 *   reviewer_openid: string
 * }[]>}
 */
function listReviewed() {
  return callFunction("reportListPending", { mode: "reviewed" }).then((r) => {
    if (!r || !r.ok || !Array.isArray(r.list)) {
      return [];
    }
    return r.list.map((row) => {
      const reviewed_at = Number(row.reviewed_at) || 0;
      return {
        id: String(row.id || ""),
        ride_id: String(row.ride_id || ""),
        ride_no: String(row.ride_no || ""),
        ride_from: String(row.ride_from || ""),
        ride_to: String(row.ride_to || ""),
        target_openid: String(row.target_openid || ""),
        reporter_openid: String(row.reporter_openid || ""),
        type: String(row.type || ""),
        detail: String(row.detail || "").trim() || "（无补充说明）",
        review_result: String(row.review_result || ""),
        review_note: String(row.review_note || ""),
        ride_action: String(row.ride_action || "none"),
        target_action: String(row.target_action || "none"),
        reviewed_at,
        reviewedAtText: formatSubmitTime(reviewed_at),
        reviewer_openid: String(row.reviewer_openid || "")
      };
    });
  });
}

/**
 * @param {string} id
 * @param {'valid'|'invalid'} result
 * @param {string} reviewNote
 * @param {'none'|'offline'} [rideAction]
 * @param {'none'|'warn'|'ban_publish_7d'|'ban_publish_30d'} [targetAction]
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
function markReviewed(id, result, reviewNote, rideAction, targetAction) {
  const reportId = String(id || "").trim();
  const rs = result === "invalid" ? "invalid" : "valid";
  const note = String(reviewNote || "").trim().slice(0, 200);
  const action = rideAction === "offline" ? "offline" : "none";
  const tAction =
    targetAction === "warn" || targetAction === "ban_publish_7d" || targetAction === "ban_publish_30d"
      ? targetAction
      : "none";
  if (!reportId) {
    return Promise.resolve({ ok: false, message: "参数错误" });
  }
  if (!note) {
    return Promise.resolve({ ok: false, message: "请填写处理说明" });
  }
  return callFunction("reportMarkReviewed", {
    reportId,
    result: rs,
    reviewNote: note,
    rideAction: action,
    targetAction: tAction
  }).then((r) => {
    if (r && r.ok) {
      return { ok: true };
    }
    return { ok: false, message: String((r && r.message) || "处理失败") };
  });
}

module.exports = {
  addReport,
  listPendingReview,
  listReviewed,
  markReviewed
};
