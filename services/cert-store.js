/**
 * 学生认证（云数据库 student_cert_apps + 云存储证明材料）
 */

const { callFunction } = require("./cloud-fn.js");

/**
 * @typedef {'pending'|'approved'|'rejected'} CertStatus
 */

/**
 * @typedef {{
 *   id: string,
 *   openid: string,
 *   real_name: string,
 *   student_id: string,
 *   proof_file_id: string,
 *   proof_temp_url?: string,
 *   status: CertStatus,
 *   review_note: string,
 *   created_at: number
 * }} CertRecord
 */

/**
 * @param {Record<string, unknown>} raw
 * @returns {CertRecord | null}
 */
function mapRecord(raw) {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const id = String(raw.id || "").trim();
  if (!id) {
    return null;
  }
  const st = String(raw.status || "pending");
  const status = st === "approved" || st === "rejected" || st === "pending" ? st : "pending";
  return {
    id,
    openid: String(raw.openid || ""),
    real_name: String(raw.real_name || ""),
    student_id: String(raw.student_id || ""),
    proof_file_id: String(raw.proof_file_id || ""),
    proof_temp_url: String(raw.proof_temp_url || ""),
    status,
    review_note: String(raw.review_note || ""),
    created_at: Number(raw.created_at) || 0
  };
}

/**
 * @returns {Promise<CertRecord | null>}
 */
function getLatest() {
  return callFunction("certGetMine", {}).then((r) => {
    if (!r || !r.ok) {
      return null;
    }
    return mapRecord(r.record);
  });
}

/**
 * @param {{ realName: string, studentId: string, proofFileId: string }}
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
function submitWithProofFile({ realName, studentId, proofFileId }) {
  const rid = String(realName || "").trim().slice(0, 32);
  const sid = String(studentId || "").trim().slice(0, 32);
  const fid = String(proofFileId || "").trim();
  if (!rid || !sid) {
    return Promise.resolve({ ok: false, message: "请填写姓名与学号" });
  }
  if (!fid.startsWith("cloud://")) {
    return Promise.resolve({ ok: false, message: "请先上传证明材料" });
  }
  return callFunction("certSubmit", {
    realName: rid,
    studentId: sid,
    proofFileId: fid
  }).then((r) => {
    if (r && r.ok) {
      return { ok: true };
    }
    return { ok: false, message: String((r && r.message) || "提交失败") };
  });
}

/**
 * @returns {Promise<CertRecord[]>}
 */
function listPendingForAdmin() {
  return callFunction("certListPending", {}).then((r) => {
    if (!r || !r.ok || !Array.isArray(r.list)) {
      return [];
    }
    return r.list
      .map((row) => mapRecord(row))
      .filter((x) => Boolean(x));
  });
}

/**
 * @param {string} certId
 * @param {'approved'|'rejected'} status
 * @param {string} reviewNote
 * @returns {Promise<boolean>}
 */
function reviewCert(certId, status, reviewNote) {
  const id = String(certId || "").trim();
  if (!id || (status !== "approved" && status !== "rejected")) {
    return Promise.resolve(false);
  }
  return callFunction("certReview", {
    certId: id,
    status,
    reviewNote: String(reviewNote || "").trim().slice(0, 200)
  }).then((r) => Boolean(r && r.ok));
}

/**
 * @param {string} openid
 * @returns {Promise<boolean>}
 */
function isApproved(openid) {
  const oid = String(openid || "").trim();
  if (!oid) {
    return Promise.resolve(false);
  }
  return getLatest().then((latest) => Boolean(latest && latest.status === "approved" && latest.openid === oid));
}

module.exports = {
  getLatest,
  submitWithProofFile,
  listPendingForAdmin,
  reviewCert,
  isApproved
};
