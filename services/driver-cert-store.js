/**
 * 司机认证（云数据库 driver_cert_apps + 云存储证件材料）
 */

const { callFunction } = require("./cloud-fn.js");

/**
 * @typedef {'pending'|'approved'|'rejected'} DriverCertStatus
 */

/**
 * @typedef {{
 *   id: string,
 *   openid: string,
 *   real_name: string,
 *   driver_license_no: string,
 *   driver_license_file_id: string,
 *   vehicle_license_file_id: string,
 *   id_card_file_id?: string,
 *   driver_license_temp_url?: string,
 *   vehicle_license_temp_url?: string,
 *   id_card_temp_url?: string,
 *   status: DriverCertStatus,
 *   review_note: string,
 *   created_at: number
 * }} DriverCertRecord
 */

/**
 * @param {Record<string, unknown>} raw
 * @returns {DriverCertRecord | null}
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
    driver_license_no: String(raw.driver_license_no || ""),
    driver_license_file_id: String(raw.driver_license_file_id || ""),
    vehicle_license_file_id: String(raw.vehicle_license_file_id || ""),
    id_card_file_id: String(raw.id_card_file_id || ""),
    driver_license_temp_url: String(raw.driver_license_temp_url || ""),
    vehicle_license_temp_url: String(raw.vehicle_license_temp_url || ""),
    id_card_temp_url: String(raw.id_card_temp_url || ""),
    status,
    review_note: String(raw.review_note || ""),
    created_at: Number(raw.created_at) || 0
  };
}

/**
 * @returns {Promise<DriverCertRecord | null>}
 */
function getLatest() {
  return callFunction("driverCertGetMine", {}).then((r) => {
    if (!r || !r.ok) {
      return null;
    }
    return mapRecord(r.record);
  });
}

/**
 * @param {{
 *   realName: string,
 *   driverLicenseNo: string,
 *   idCardFileId: string,
 *   driverLicenseFileId: string,
 *   vehicleLicenseFileId: string
 * }}
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
function submitWithProofFiles({
  realName,
  driverLicenseNo,
  idCardFileId,
  driverLicenseFileId,
  vehicleLicenseFileId
}) {
  const rn = String(realName || "").trim().slice(0, 32);
  const ln = String(driverLicenseNo || "").trim().slice(0, 32);
  const iFid = String(idCardFileId || "").trim();
  const dFid = String(driverLicenseFileId || "").trim();
  const vFid = String(vehicleLicenseFileId || "").trim();
  if (!rn || !ln) {
    return Promise.resolve({ ok: false, message: "请填写姓名与驾驶证号" });
  }
  if (!iFid.startsWith("cloud://")) {
    return Promise.resolve({ ok: false, message: "请先上传身份证照片" });
  }
  if (!dFid.startsWith("cloud://")) {
    return Promise.resolve({ ok: false, message: "请先上传驾驶证照片" });
  }
  if (!vFid.startsWith("cloud://")) {
    return Promise.resolve({ ok: false, message: "请先上传行驶证照片" });
  }
  return callFunction("driverCertSubmit", {
    realName: rn,
    driverLicenseNo: ln,
    idCardFileId: iFid,
    driverLicenseFileId: dFid,
    vehicleLicenseFileId: vFid
  }).then((r) => {
    if (r && r.ok) {
      return { ok: true };
    }
    return { ok: false, message: String((r && r.message) || "提交失败") };
  });
}

/**
 * @returns {Promise<DriverCertRecord[]>}
 */
function listPendingForAdmin() {
  return callFunction("driverCertListPending", {}).then((r) => {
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
  return callFunction("driverCertReview", {
    certId: id,
    status,
    reviewNote: String(reviewNote || "").trim().slice(0, 200)
  }).then((r) => Boolean(r && r.ok));
}

/**
 * @returns {Promise<boolean>}
 */
function isCurrentUserApproved() {
  return getLatest().then((latest) => Boolean(latest && latest.status === "approved"));
}

module.exports = {
  getLatest,
  submitWithProofFiles,
  listPendingForAdmin,
  reviewCert,
  isCurrentUserApproved
};

