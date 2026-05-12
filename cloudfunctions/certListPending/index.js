const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

async function assertAdmin(openid) {
  const r = await db.collection("app_admins").where({ openid }).limit(1).get();
  const row = r.data && r.data[0] ? r.data[0] : null;
  return Boolean(row);
}

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const me = String(OPENID || "").trim();
  if (!me) {
    return { ok: false, message: "未登录" };
  }
  const okAdmin = await assertAdmin(me);
  if (!okAdmin) {
    return { ok: false, message: "无权限" };
  }

  const res = await db
    .collection("student_cert_apps")
    .where({ status: "pending" })
    .limit(50)
    .get()
    .catch(() => ({ data: [] }));

  const rows = Array.isArray(res.data) ? res.data.slice() : [];
  rows.sort((a, b) => (Number(a.created_at) || 0) - (Number(b.created_at) || 0));
  const list = rows.map((row) => ({
    id: String(row._id || ""),
    openid: String(row.openid || ""),
    real_name: String(row.real_name || ""),
    student_id: String(row.student_id || ""),
    proof_file_id: String(row.proof_file_id || ""),
    created_at: Number(row.created_at) || 0,
    sec_risk_flag: Boolean(row.sec_risk_flag),
    sec_risk_reason: String(row.sec_risk_reason || "")
  }));

  /** 管理员端预览：须由云函数换链（客户端 getTempFileURL 对他人上传文件常失败） */
  const fileIdSet = new Set(
    list.map((x) => String(x.proof_file_id || "").trim()).filter((fid) => fid.startsWith("cloud://"))
  );
  const fileList = Array.from(fileIdSet);
  /** @type {Record<string, string>} */
  const fidToUrl = {};
  if (fileList.length) {
    const chunkSize = 50;
    for (let i = 0; i < fileList.length; i += chunkSize) {
      const chunk = fileList.slice(i, i + chunkSize).map((fileID) => ({ fileID, maxAge: 86400 }));
      try {
        const tr = await cloud.getTempFileURL({ fileList: chunk });
        const fl = tr && tr.fileList ? tr.fileList : [];
        fl.forEach((item) => {
          const fid = item && item.fileID ? String(item.fileID) : "";
          const u = item && item.tempFileURL ? String(item.tempFileURL) : "";
          if (fid && u) {
            fidToUrl[fid] = u;
          }
        });
      } catch {
        // 换链失败则 proof_temp_url 为空，由前端提示
      }
    }
  }

  const out = list.map((item) => ({
    ...item,
    proof_temp_url: fidToUrl[item.proof_file_id] || ""
  }));

  return { ok: true, list: out };
};
