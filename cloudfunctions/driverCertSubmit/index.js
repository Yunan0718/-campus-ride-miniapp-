const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

function isCloudFileId(s) {
  const v = String(s || "").trim();
  return v.startsWith("cloud://");
}

function contentTypeFromFileId(fileId) {
  const s = String(fileId || "").toLowerCase();
  if (s.endsWith(".png")) return "image/png";
  if (s.endsWith(".webp")) return "image/webp";
  if (s.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

async function secCheckImageFileId(fileId) {
  const fid = String(fileId || "").trim();
  if (!fid) {
    return { flagged: false, reason: "", errCode: 0 };
  }
  try {
    const dl = await cloud.downloadFile({ fileID: fid });
    const media = dl && dl.fileContent ? dl.fileContent : null;
    if (!media) {
      return { flagged: true, reason: "security_download_failed", errCode: -1 };
    }
    const res = await cloud.openapi.security.imgSecCheck({
      media: {
        contentType: contentTypeFromFileId(fid),
        value: media
      }
    });
    const errCode = res && typeof res.errCode === "number" ? res.errCode : 0;
    if (errCode !== 0) {
      return { flagged: true, reason: "security_flagged", errCode };
    }
    return { flagged: false, reason: "", errCode: 0 };
  } catch {
    return { flagged: true, reason: "security_check_exception", errCode: -2 };
  }
}

/**
 * @param {{
 *   realName?: string,
 *   driverLicenseNo?: string,
 *   idCardFileId?: string,
 *   driverLicenseFileId?: string,
 *   vehicleLicenseFileId?: string
 * }} event
 */
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, message: "未登录" };
  }

  const payload = event && typeof event === "object" ? event : {};
  const realName = String(payload.realName || "").trim().slice(0, 32);
  const driverLicenseNo = String(payload.driverLicenseNo || "").trim().slice(0, 32);
  const idCardFileId = String(payload.idCardFileId || "").trim();
  const driverLicenseFileId = String(payload.driverLicenseFileId || "").trim();
  const vehicleLicenseFileId = String(payload.vehicleLicenseFileId || "").trim();

  if (!realName || !driverLicenseNo) {
    return { ok: false, message: "请填写姓名与驾驶证号" };
  }
  if (!isCloudFileId(idCardFileId)) {
    return { ok: false, message: "请先上传身份证照片" };
  }
  if (!isCloudFileId(driverLicenseFileId)) {
    return { ok: false, message: "请先上传驾驶证照片" };
  }
  if (!isCloudFileId(vehicleLicenseFileId)) {
    return { ok: false, message: "请先上传行驶证照片" };
  }
  const checkIdCard = await secCheckImageFileId(idCardFileId);
  const checkDriver = await secCheckImageFileId(driverLicenseFileId);
  const checkVehicle = await secCheckImageFileId(vehicleLicenseFileId);
  const checks = [checkIdCard, checkDriver, checkVehicle];
  const riskFlag = checks.some((x) => x && x.flagged);
  const riskReasons = checks
    .map((x, i) => {
      if (!x || !x.flagged) return "";
      if (i === 0) return `id_card:${x.reason}:${x.errCode}`;
      if (i === 1) return `driver_license:${x.reason}:${x.errCode}`;
      return `vehicle_license:${x.reason}:${x.errCode}`;
    })
    .filter(Boolean)
    .join(" | ");

  const coll = db.collection("driver_cert_apps");
  const recent = await coll
    .where({ openid })
    .limit(30)
    .get()
    .catch(() => ({ data: [] }));
  const rows = Array.isArray(recent.data) ? recent.data.slice() : [];
  rows.sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
  const row0 = rows[0] || null;
  if (rows.some((r) => String(r.status || "") === "pending")) {
    return { ok: false, message: "已有审核中的申请，请等待处理" };
  }
  if (row0 && String(row0.status || "") === "approved") {
    return { ok: false, message: "您已通过司机认证，无需重复提交" };
  }

  const now = Date.now();
  const addRes = await coll.add({
    data: {
      openid,
      real_name: realName,
      id_card_file_id: idCardFileId,
      driver_license_no: driverLicenseNo,
      driver_license_file_id: driverLicenseFileId,
      vehicle_license_file_id: vehicleLicenseFileId,
      sec_risk_flag: riskFlag,
      sec_risk_reason: riskReasons,
      sec_check_at: now,
      status: "pending",
      review_note: "",
      created_at: now
    }
  });
  const id = addRes._id ? String(addRes._id) : "";
  return { ok: true, id };
};

