/**
 * 拼车申请：微信云开发（云数据库 + 云函数写入/处理）
 */
const authStore = require("./auth-store.js");

function getDb() {
  if (!wx.cloud || !wx.cloud.database) {
    throw new Error("未初始化云开发");
  }
  return wx.cloud.database();
}

/**
 * @typedef {'pending'|'accepted'|'boarded'|'rejected'|'cancelled_by_applicant'} AppStatus
 */

/**
 * @typedef {{
 *   id: string,
 *   ride_id: string,
 *   applicant_openid: string,
 *   publisher_openid: string,
 *   seats: number,
 *   note: string,
 *   status: AppStatus,
 *   created_at: number
 * }} BookingApplication
 */

function loadAll() {
  return Promise.resolve([]);
}

/**
 * @param {{ rideId: string, publisherOpenid: string, applicantOpenid: string, seats: number, note?: string }}
 */
function submitApplication({ rideId, publisherOpenid, applicantOpenid, seats, note }) {
  const data = {
    rideId: String(rideId || "").trim(),
    publisherOpenid: String(publisherOpenid || "").trim(),
    seats: Math.max(1, Math.min(6, Math.floor(Number(seats) || 1))),
    note: String(note || "").trim().slice(0, 200)
  };
  const callSubmit = (retry) =>
    wx.cloud
      .callFunction({
        name: "bookingSubmit",
        data
      })
      .catch((err) => {
        const msg = String((err && (err.errMsg || err.message)) || "").toLowerCase();
        const retryable =
          msg.includes("timeout") ||
          msg.includes("timed out") ||
          msg.includes("network") ||
          msg.includes("request:fail") ||
          msg.includes("econnreset");
        if (retry > 0 && retryable) {
          return callSubmit(retry - 1);
        }
        return Promise.reject(err);
      });
  return callSubmit(1)
    .then((res) => {
      const out = res && res.result ? res.result : {};
      if (!out.ok) return { ok: false, message: out.message || "申请失败" };
      return { ok: true, application: { id: String(out.applicationId || "") } };
    })
    .catch((err) => {
      const msg = String((err && (err.errMsg || err.message)) || "").trim();
      return { ok: false, message: msg || "申请失败" };
    });
}

/**
 * @param {string} applicantOpenid
 */
function listForApplicant(applicantOpenid) {
  const oid = String(applicantOpenid || "").trim();
  if (!oid) return Promise.resolve([]);
  const db = getDb();
  return db
    .collection("booking_applications")
    .where({ applicant_openid: oid })
    .get()
    .then((res) => {
      const rows = Array.isArray(res && res.data) ? res.data : [];
      rows.sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));
      return rows.map((x) => ({ ...x, id: x._id ? String(x._id) : x.id }));
    })
    .catch(() => []);
}

/**
 * @param {string} rideId
 */
function listForRide(rideId) {
  const rid = String(rideId || "").trim();
  if (!rid) return Promise.resolve([]);
  const oid = String(authStore.getOpenid() || "").trim();
  if (!oid) return Promise.resolve([]);
  const db = getDb();
  return db
    .collection("booking_applications")
    .where({ ride_id: rid, publisher_openid: oid })
    .get()
    .then((res) => {
      const rows = Array.isArray(res && res.data) ? res.data : [];
      rows.sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));
      return rows.map((x) => ({ ...x, id: x._id ? String(x._id) : x.id }));
    })
    .catch(() => []);
}

/**
 * @param {string} appId
 * @param {string} _publisherOpenid
 * @param {'accepted'|'rejected'|'boarded'} next
 * @param {{ rideId?: string }} [opts]
 */
function setApplicationStatus(appId, _publisherOpenid, next, opts) {
  return wx.cloud
    .callFunction({
      name: "bookingSetStatus",
      data: {
        applicationId: String(appId || "").trim(),
        next,
        rideId: String(opts && opts.rideId ? opts.rideId : "")
      }
    })
    .then((res) => {
      const out = res && res.result ? res.result : {};
      if (!out.ok) return { ok: false, message: out.message || "处理失败" };
      return { ok: true };
    })
    .catch(() => ({ ok: false, message: "处理失败" }));
}

/**
 * 申请者撤销待处理申请（服务端校验 openid，勿信任前端传的身份）。
 * @param {string} applicationId
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
function cancelByApplicant(applicationId) {
  const id = String(applicationId || "").trim();
  if (!id) {
    return Promise.resolve({ ok: false, message: "参数错误" });
  }
  return wx.cloud
    .callFunction({
      name: "bookingCancelByApplicant",
      data: { applicationId: id }
    })
    .then((res) => {
      const out = res && res.result ? res.result : {};
      if (!out.ok) {
        return { ok: false, message: String(out.message || "").trim() || "无法撤销" };
      }
      return { ok: true };
    })
    .catch(() => ({ ok: false, message: "网络异常" }));
}

function updateByApplicant(applicationId, seats, note) {
  const id = String(applicationId || "").trim();
  if (!id) return Promise.resolve({ ok: false, message: "参数错误" });
  return wx.cloud
    .callFunction({
      name: "bookingUpdateByApplicant",
      data: {
        applicationId: id,
        seats: Math.max(1, Math.min(6, Math.floor(Number(seats) || 1))),
        note: String(note || "").trim().slice(0, 200)
      }
    })
    .then((res) => {
      const out = res && res.result ? res.result : {};
      if (!out.ok) return { ok: false, message: out.message || "修改失败" };
      return { ok: true };
    })
    .catch(() => ({ ok: false, message: "网络异常" }));
}

module.exports = {
  loadAll,
  submitApplication,
  listForApplicant,
  listForRide,
  setApplicationStatus,
  cancelByApplicant,
  updateByApplicant
};
