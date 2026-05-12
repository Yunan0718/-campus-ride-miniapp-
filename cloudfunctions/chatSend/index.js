const cloud = require("wx-server-sdk");
const crypto = require("crypto");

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

function now() {
  return Date.now();
}

/**
 * @param {string} rideId
 * @param {string} a
 * @param {string} b
 */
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

/**
 * @param {string} openid
 * @returns {Promise<string>}
 */
async function nicknameOf(openid) {
  const oid = String(openid || "").trim();
  if (!oid) return "";
  const r = await db.collection("user_profiles").where({ openid: oid }).limit(1).get().catch(() => ({ data: [] }));
  const row = r && Array.isArray(r.data) ? r.data[0] : null;
  return row && row.nickname ? String(row.nickname).trim().slice(0, 32) : "";
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const fromOpenid = String(OPENID || "").trim();
  const rideId = String(event.rideId || "").trim();
  const toOpenid = String(event.toOpenid || "").trim();
  const text = String(event.text || "").trim().slice(0, 500);

  if (!fromOpenid) {
    return { ok: false, message: "未登录" };
  }
  if (!rideId || !toOpenid || !text) {
    return { ok: false, message: "参数错误" };
  }
  if (toOpenid === fromOpenid) {
    return { ok: false, message: "不能给自己发消息" };
  }

  const blk = await db
    .collection("user_blocks")
    .where({
      blocker_openid: db.command.in([fromOpenid, toOpenid]),
      blocked_openid: db.command.in([fromOpenid, toOpenid])
    })
    .limit(1)
    .get()
    .catch(() => ({ data: [] }));
  if (blk && Array.isArray(blk.data) && blk.data.length) {
    return { ok: false, message: "对方已设置拉黑，无法发送消息" };
  }

  try {
    await secCheckText(text);
  } catch (e) {
    return { ok: false, message: String((e && e.message) || "内容含违规信息") };
  }

  const rideCur = await db.collection("rides").doc(rideId).get().catch(() => null);
  const ride = rideCur && rideCur.data ? rideCur.data : null;
  if (!ride) {
    return { ok: false, message: "行程不存在" };
  }
  const publisher = String(ride.openid || "").trim();
  if (!publisher) {
    return { ok: false, message: "行程数据异常" };
  }
  const directToPublisher = toOpenid === publisher || fromOpenid === publisher;
  if (!directToPublisher) {
    const allowed = new Set([publisher]);
    const apps = await db
      .collection("booking_applications")
      .where({ ride_id: rideId })
      .get()
      .catch(() => ({ data: [] }));
    const appRows = Array.isArray(apps.data) ? apps.data : [];
    appRows.forEach((r) => {
      const o = String(r.applicant_openid || "").trim();
      if (o) {
        allowed.add(o);
      }
    });
    if (!allowed.has(fromOpenid) || !allowed.has(toOpenid)) {
      return { ok: false, message: "仅可与本行程相关用户联系" };
    }
  }

  const convId = convIdOf(rideId, fromOpenid, toOpenid);
  const convDocId = convDocIdOf(convId);
  const t = now();
  const convCol = db.collection("chat_conversations");
  const msgCol = db.collection("chat_messages");
  const fromNick = await nicknameOf(fromOpenid);
  const toNick = await nicknameOf(toOpenid);
  const labels = {
    [fromOpenid]: fromNick,
    [toOpenid]: toNick
  };

  // upsert conversation
  try {
    await convCol.doc(convDocId).set({
      data: {
        _id: convDocId,
        convId,
        rideId,
        participants: [fromOpenid, toOpenid],
        participant_labels: labels,
        updatedAt: t,
        createdAt: t,
        lastText: text,
        lastAt: t,
        lastFrom: fromOpenid
      }
    });
  } catch (e) {
    // 若已存在则 update
    await convCol.doc(convDocId).update({
      data: {
        updatedAt: t,
        convId,
        participant_labels: labels,
        lastText: text,
        lastAt: t,
        lastFrom: fromOpenid
      }
    });
  }

  await msgCol.add({
    data: {
      convId,
      rideId,
      fromOpenid,
      toOpenid,
      text,
      createdAt: t
    }
  });

  return { ok: true, convId, createdAt: t };
};

