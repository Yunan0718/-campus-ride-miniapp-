const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/**
 * 与小程序 utils/subscribe-tmpl.js 保持一致（部署后也可仅改此处）。
 * 模板关键词（thing1/time2 等）须与公众平台所选模板字段一致，否则发送失败。
 */
const TMPL_NEW_APPLY = String(process.env.TMPL_NEW_APPLY || "").trim();
const TMPL_APPLY_RESULT = String(process.env.TMPL_APPLY_RESULT || "").trim();
const TMPL_DEPART_SOON = String(process.env.TMPL_DEPART_SOON || "").trim();

/** 正式版填 formal；开发/体验可改为 developer / trial */
const MINIPROGRAM_STATE = "formal";

/**
 * @param {string} s
 * @param {number} max
 */
function sliceStr(s, max) {
  const t = String(s || "").trim();
  if (t.length <= max) {
    return t;
  }
  return `${t.slice(0, Math.max(0, max - 1))}…`;
}

/**
 * 按你创建的模板调整字段名与取值；以下为常见「thing + time + thing」组合示例。
 * @param {string} kind
 * @param {{ route: string, departAt: string, seats?: number, resultLabel?: string }} payload
 * @returns {Record<string, { value: string }>}
 */
function buildTemplateData(kind, payload) {
  const route = sliceStr(payload.route, 20);
  const depart = sliceStr(payload.departAt, 16);
  if (kind === "new_apply") {
    const seats = Math.max(1, Math.floor(Number(payload.seats) || 1));
    return {
      thing1: { value: route || "行程" },
      time2: { value: depart || "—" },
      thing3: { value: `${seats}人申请` }
    };
  }
  if (kind === "apply_result") {
    return {
      thing1: { value: sliceStr(payload.resultLabel || "处理结果", 20) },
      thing2: { value: route || "行程" },
      time3: { value: depart || "—" }
    };
  }
  if (kind === "depart_soon") {
    return {
      thing1: { value: route || "行程" },
      time2: { value: depart || "—" },
      thing3: { value: "即将出发请准备" }
    };
  }
  return {};
}

/**
 * @param {string} kind
 * @param {string} templateId
 * @param {string} touser
 * @param {string} page
 * @param {Record<string, { value: string }>} data
 */
async function sendRaw(kind, templateId, touser, page, data) {
  if (!templateId || !touser) {
    return { skipped: true };
  }
  try {
    await cloud.openapi.subscribeMessage.send({
      touser: String(touser),
      templateId: String(templateId),
      page: String(page || "pages/index/index"),
      data,
      miniprogram_state: MINIPROGRAM_STATE
    });
    return { ok: true };
  } catch (err) {
    const msg = err && err.message ? String(err.message) : String(err);
    return { ok: false, message: msg };
  }
}

/**
 * @param {import("wx-server-sdk").DB.Database} db
 * @param {string} rideId
 */
async function loadRide(db, rideId) {
  const rideCur = await db
    .collection("rides")
    .doc(rideId)
    .get()
    .catch(() => null);
  const ride = rideCur && rideCur.data ? rideCur.data : null;
  return ride;
}

/**
 * @param {import("wx-server-sdk").DB.Database} db
 * @param {string} rideId
 * @param {string} openid
 */
async function isRideParticipant(db, rideId, openid) {
  const oid = String(openid || "").trim();
  if (!oid) {
    return false;
  }
  const ride = await loadRide(db, rideId);
  if (!ride) {
    return false;
  }
  if (String(ride.openid || "") === oid) {
    return true;
  }
  const cnt = await db
    .collection("booking_applications")
    .where({
      ride_id: rideId,
      applicant_openid: oid,
      status: "accepted"
    })
    .count();
  return cnt && cnt.total > 0;
}

exports.main = async (event) => {
  const payload = event && typeof event === "object" ? event : {};
  const kind = String(payload.kind || "").trim();
  const rideId = String(payload.rideId || "").trim();
  const applicationId = String(payload.applicationId || "").trim();
  const touserIn = String(payload.touser || "").trim();
  const seatsOverride = payload.seats != null ? Number(payload.seats) : undefined;
  const resultLabelIn = String(payload.resultLabel || "").trim();

  const { OPENID } = cloud.getWXContext();
  const callerOpenid = String(OPENID || "").trim();

  const db = cloud.database();

  if (kind === "new_apply") {
    if (!rideId || !applicationId) {
      return { ok: false, message: "参数错误" };
    }
    const appCur = await db
      .collection("booking_applications")
      .doc(applicationId)
      .get()
      .catch(() => null);
    const app = appCur && appCur.data ? appCur.data : null;
    if (!app || String(app.ride_id) !== rideId) {
      return { ok: false, message: "申请不存在" };
    }
    if (String(app.status) !== "pending") {
      return { ok: false, message: "状态不可推送" };
    }
    if (callerOpenid && String(app.applicant_openid) !== callerOpenid) {
      return { ok: false, message: "无权限" };
    }
    const ride = await loadRide(db, rideId);
    if (!ride) {
      return { ok: false, message: "行程不存在" };
    }
    const publisher = String(ride.openid || "").trim();
    if (!publisher) {
      return { ok: false, message: "发布者无效" };
    }
    const route = `${ride.from || ""}→${ride.to || ""}`;
    const departAt = String(ride.depart_at || "");
    const seats =
      seatsOverride != null && Number.isFinite(seatsOverride)
        ? Math.max(1, Math.floor(seatsOverride))
        : Math.max(1, Math.floor(Number(app.seats) || 1));
    const pagePath = `pages/ride-manage/ride-manage?id=${encodeURIComponent(rideId)}`;
    const data = buildTemplateData("new_apply", { route, departAt, seats });
    const send = await sendRaw("new_apply", TMPL_NEW_APPLY, publisher, pagePath, data);
    return { ok: true, send };
  }

  if (kind === "apply_result") {
    if (!rideId || !applicationId) {
      return { ok: false, message: "参数错误" };
    }
    const appCur = await db
      .collection("booking_applications")
      .doc(applicationId)
      .get()
      .catch(() => null);
    const app = appCur && appCur.data ? appCur.data : null;
    if (!app || String(app.ride_id) !== rideId) {
      return { ok: false, message: "申请不存在" };
    }
    const st = String(app.status);
    if (st !== "accepted" && st !== "rejected") {
      return { ok: false, message: "状态不可推送" };
    }
    if (callerOpenid && String(app.publisher_openid) !== callerOpenid) {
      return { ok: false, message: "无权限" };
    }
    const applicant = String(app.applicant_openid || "").trim();
    if (!applicant) {
      return { ok: false, message: "申请者无效" };
    }
    const ride = await loadRide(db, rideId);
    if (!ride) {
      return { ok: false, message: "行程不存在" };
    }
    const route = `${ride.from || ""}→${ride.to || ""}`;
    const departAt = String(ride.depart_at || "");
    let resultLabel = resultLabelIn;
    if (!resultLabel) {
      resultLabel = st === "accepted" ? "已通过" : "未通过";
    }
    const pagePath = `pages/detail/detail?id=${encodeURIComponent(rideId)}`;
    const data = buildTemplateData("apply_result", { route, departAt, resultLabel });
    const send = await sendRaw("apply_result", TMPL_APPLY_RESULT, applicant, pagePath, data);
    return { ok: true, send };
  }

  if (kind === "depart_soon") {
    if (!rideId || !touserIn) {
      return { ok: false, message: "参数错误" };
    }
    const okPart = await isRideParticipant(db, rideId, touserIn);
    if (!okPart) {
      return { ok: false, message: "非行程相关人员" };
    }
    const dup = await db
      .collection("depart_remind_log")
      .where({ ride_id: rideId, openid: touserIn })
      .count()
      .catch(() => ({ total: 0 }));
    if (dup && dup.total > 0) {
      return { ok: true, skipped: true };
    }
    const ride = await loadRide(db, rideId);
    if (!ride || String(ride.status) !== "active") {
      return { ok: false, message: "行程不可用" };
    }
    const ts = ride.trip_status || "open";
    if (ts !== "open" && ts !== "full") {
      return { ok: false, message: "行程未在进行中" };
    }
    const route = `${ride.from || ""}→${ride.to || ""}`;
    const departAt = String(ride.depart_at || "");
    const pagePath = `pages/detail/detail?id=${encodeURIComponent(rideId)}`;
    const data = buildTemplateData("depart_soon", { route, departAt });
    const send = await sendRaw("depart_soon", TMPL_DEPART_SOON, touserIn, pagePath, data);
    if (send && send.ok) {
      await db
        .collection("depart_remind_log")
        .add({
          data: {
            ride_id: rideId,
            openid: touserIn,
            created_at: Date.now()
          }
        })
        .catch(() => {});
    }
    return { ok: true, send };
  }

  return { ok: false, message: "未知类型" };
};
