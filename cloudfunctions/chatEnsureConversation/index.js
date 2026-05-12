const cloud = require("wx-server-sdk");
const crypto = require("crypto");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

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

  if (!fromOpenid) {
    return { ok: false, message: "未登录" };
  }
  if (!rideId || !toOpenid) {
    return { ok: false, message: "参数错误" };
  }
  if (toOpenid === fromOpenid) {
    return { ok: false, message: "不能与自己创建会话" };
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
  // 允许任意用户直接联系发布者；若不是与发布者会话，则仍要求双方是行程相关人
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
  const t = Date.now();
  const convCol = db.collection("chat_conversations");
  const fromNick = await nicknameOf(fromOpenid);
  const toNick = await nicknameOf(toOpenid);
  const labels = {
    [fromOpenid]: fromNick,
    [toOpenid]: toNick
  };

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
        lastText: "",
        lastAt: 0,
        lastFrom: ""
      }
    });
  } catch (e) {
    await convCol.doc(convDocId).update({
      data: {
        updatedAt: t,
        convId,
        participant_labels: labels
      }
    });
  }

  return { ok: true, convId };
};

