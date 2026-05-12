const cloud = require("wx-server-sdk");
const crypto = require("crypto");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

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

function convIdOf(rideId, a, b) {
  const x = a < b ? a : b;
  const y = a < b ? b : a;
  return `conv__${rideId}__${x}__${y}`;
}

function convDocIdOf(convId) {
  const raw = String(convId || "");
  if (raw && raw.length <= 64) {
    return raw;
  }
  return `conv_${crypto.createHash("md5").update(raw).digest("hex")}`;
}

async function nicknameOf(db, openid) {
  const oid = String(openid || "").trim();
  if (!oid) return "";
  const r = await db.collection("user_profiles").where({ openid: oid }).limit(1).get().catch(() => ({ data: [] }));
  const row = r && Array.isArray(r.data) ? r.data[0] : null;
  return row && row.nickname ? String(row.nickname).trim().slice(0, 32) : "";
}

function formatRideLabel(rideId, ride) {
  const row = ride && typeof ride === "object" ? ride : {};
  const rideNo = String(row.ride_no || "").trim();
  if (rideNo) return rideNo;
  const from = String(row.from || "").trim();
  const to = String(row.to || "").trim();
  if (from && to) return `${from}→${to}`;
  const id = String(rideId || "").trim();
  return `行程${id.slice(-6)}`;
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, message: "未登录" };

  const payload = event && typeof event === "object" ? event : {};
  const rideId = String(payload.rideId || "").trim();
  const seats = Math.max(1, Math.min(6, Math.floor(Number(payload.seats) || 1)));
  const note = String(payload.note || "").trim().slice(0, 200);

  if (!rideId) return { ok: false, message: "参数错误" };
  try {
    await secCheckText(note);
  } catch (e) {
    return { ok: false, message: String((e && e.message) || "内容含违规信息") };
  }

  const db = cloud.database();
  const rideRes = await db.collection("rides").doc(rideId).get().catch(() => null);
  const ride = rideRes && rideRes.data ? rideRes.data : null;
  if (!ride) {
    return { ok: false, message: "行程不存在" };
  }
  const publisherOpenid = String(ride.openid || "").trim();
  if (!publisherOpenid) {
    return { ok: false, message: "行程数据异常" };
  }
  if (publisherOpenid === openid) return { ok: false, message: "不能向自己发起的行程申请" };
  if (String(ride.status) !== "active" || String(ride.trip_status || "open") !== "open") {
    return { ok: false, message: "当前行程不可申请" };
  }
  const seatsLeft = Math.max(0, Math.floor(Number(ride.seats_left) || 0));
  if (seatsLeft <= 0 || seats > seatsLeft) {
    return { ok: false, message: "余座不足" };
  }

  const profileRes = await db.collection("user_profiles").where({ openid }).limit(1).get().catch(() => ({ data: [] }));
  const profileRow = profileRes && Array.isArray(profileRes.data) ? profileRes.data[0] : null;
  const applicantNickname = profileRow && profileRow.nickname ? String(profileRow.nickname).trim().slice(0, 32) : "";
  const dup = await db
    .collection("booking_applications")
    .where({
      ride_id: rideId,
      applicant_openid: openid,
      status: db.command.in(["pending", "accepted"])
    })
    .count();
  if (dup && dup.total > 0) return { ok: false, message: "该行程已有进行中的申请" };

  const now = Date.now();
  const rideLabel = formatRideLabel(rideId, ride);
  const doc = {
    ride_id: rideId,
    applicant_openid: openid,
    applicant_nickname: applicantNickname,
    publisher_openid: publisherOpenid,
    seats,
    note,
    status: "pending",
    created_at: now,
    updated_at: now
  };

  const res = await db.collection("booking_applications").add({ data: doc });
  // 申请提交后创建或更新会话
  try {
    const convId = convIdOf(rideId, openid, publisherOpenid);
    const convDocId = convDocIdOf(convId);
    const fromNick = applicantNickname || (await nicknameOf(db, openid));
    const toNick = await nicknameOf(db, publisherOpenid);
    const labels = {
      [openid]: fromNick,
      [publisherOpenid]: toNick
    };
    await db.collection("chat_conversations").doc(convDocId).set({
      data: {
        _id: convDocId,
        convId,
        rideId,
        participants: [openid, publisherOpenid],
        participant_labels: labels,
        updatedAt: now,
        createdAt: now,
        lastText: "",
        lastAt: 0,
        lastFrom: ""
      }
    });
  } catch (e) {
    // 会话已存在时更新展示信息
    try {
      const convId = convIdOf(rideId, openid, publisherOpenid);
      const convDocId = convDocIdOf(convId);
      const fromNick = applicantNickname || (await nicknameOf(db, openid));
      const toNick = await nicknameOf(db, publisherOpenid);
      const labels = {
        [openid]: fromNick,
        [publisherOpenid]: toNick
      };
      await db.collection("chat_conversations").doc(convDocId).update({
        data: {
          updatedAt: now,
          convId,
          participant_labels: labels
        }
      });
    } catch (_) {}
  }
  await db.collection("system_notices").add({
    data: {
      type: "booking_submit",
      target_openid: publisherOpenid,
      from_openid: openid,
      title: "收到新的拼车申请",
      body: `${rideLabel} 收到 ${seats} 人申请`,
      target_url: `/pages/ride-manage/ride-manage?id=${encodeURIComponent(rideId)}`,
      related_ride_id: rideId,
      related_application_id: res && res._id ? String(res._id) : "",
      created_at: now
    }
  });
  const applicationId = res && res._id ? String(res._id) : "";
  try {
    await cloud.callFunction({
      name: "subscribeNotify",
      data: {
        kind: "new_apply",
        rideId,
        applicationId,
        seats
      }
    });
  } catch (err) {
  }
  return { ok: true, applicationId };
};

