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
 * @param {{ realName?: string, studentId?: string, proofFileId?: string }} event
 */
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, message: "未登录" };
  }

  const payload = event && typeof event === "object" ? event : {};
  const realName = String(payload.realName || "").trim().slice(0, 32);
  const studentId = String(payload.studentId || "").trim().slice(0, 32);
  const proofFileId = String(payload.proofFileId || "").trim();

  if (!realName || !studentId) {
    return { ok: false, message: "请填写姓名与学号" };
  }
  if (!isCloudFileId(proofFileId)) {
    return { ok: false, message: "请先上传证明材料" };
  }
  const secCheck = await secCheckImageFileId(proofFileId);

  const coll = db.collection("student_cert_apps");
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
    return { ok: false, message: "您已通过认证，无需重复提交" };
  }

  const now = Date.now();
  const addRes = await coll.add({
    data: {
      openid,
      real_name: realName,
      student_id: studentId,
      proof_file_id: proofFileId,
      sec_risk_flag: Boolean(secCheck.flagged),
      sec_risk_reason: String(secCheck.reason || ""),
      sec_check_err_code: Number(secCheck.errCode || 0),
      sec_check_at: now,
      status: "pending",
      review_note: "",
      created_at: now
    }
  });
  const id = addRes._id ? String(addRes._id) : "";
  return { ok: true, id };
};
