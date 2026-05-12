const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

async function secCheckText(content) {
  const text = String(content || "").trim();
  if (!text) return;
  try {
    const res = await cloud.openapi.security.msgSecCheck({ content: text });
    const errCode = res && typeof res.errCode === "number" ? res.errCode : 0;
    if (errCode !== 0) {
      throw new Error("内容含违规信息");
    }
  } catch {
    throw new Error("内容含违规信息");
  }
}

/**
 * @param {{ rideId?: string, targetOpenid?: string, type?: string, detail?: string }} event
 */
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const reporter = String(OPENID || "").trim();
  if (!reporter) {
    return { ok: false, message: "未登录" };
  }

  const payload = event && typeof event === "object" ? event : {};
  const rideId = String(payload.rideId || "").trim();
  const targetOpenidInput = String(payload.targetOpenid || "").trim();
  const type = String(payload.type || "其他").trim().slice(0, 32);
  const detail = String(payload.detail || "").trim().slice(0, 500);

  if (!rideId) {
    return { ok: false, message: "参数错误" };
  }
  if (detail.length < 5) {
    return { ok: false, message: "请至少填写 5 个字的补充说明" };
  }
  try {
    await secCheckText(type);
    await secCheckText(detail);
  } catch (e) {
    return { ok: false, message: String((e && e.message) || "内容含违规信息") };
  }

  const rideCur = await db.collection("rides").doc(rideId).get().catch(() => null);
  const ride = rideCur && rideCur.data ? rideCur.data : null;
  if (!ride) {
    return { ok: false, message: "行程不存在" };
  }
  const targetOpenid = String(ride.openid || "").trim();
  if (!targetOpenid) {
    return { ok: false, message: "行程数据异常" };
  }
  // 若传入目标 openid 且与行程发布者不一致，则按异常请求拦截
  if (targetOpenidInput && targetOpenidInput !== targetOpenid) {
    return { ok: false, message: "举报对象不匹配" };
  }
  if (targetOpenid === reporter) {
    return { ok: false, message: "参数无效" };
  }

  const dup = await db
    .collection("user_reports")
    .where({
      ride_id: rideId,
      reporter_openid: reporter,
      reviewed: false
    })
    .count()
    .catch(() => ({ total: 0 }));
  if (dup && Number(dup.total) > 0) {
    return { ok: false, message: "你已提交过该行程举报，请等待处理" };
  }

  const now = Date.now();
  await db.collection("user_reports").add({
    data: {
      ride_id: rideId,
      target_openid: targetOpenid,
      reporter_openid: reporter,
      type,
      detail,
      reviewed: false,
      review_result: "",
      review_note: "",
      created_at: now
    }
  });
  return { ok: true };
};
