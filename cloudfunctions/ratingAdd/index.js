const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const fromOpenid = String(OPENID || "").trim();
  if (!fromOpenid) {
    return { ok: false, message: "未登录" };
  }
  const payload = event && typeof event === "object" ? event : {};
  const toOpenid = String(payload.toOpenid || "").trim();
  const rideId = String(payload.rideId || "").trim();
  const stars = Math.min(5, Math.max(1, Math.floor(Number(payload.stars) || 0)));
  const comment = String(payload.comment || "").trim().slice(0, 300);
  if (!toOpenid || !rideId || !stars) {
    return { ok: false, message: "参数错误" };
  }
  if (toOpenid === fromOpenid) {
    return { ok: false, message: "不能评价自己" };
  }

  const db = cloud.database();
  const rideCur = await db.collection("rides").doc(rideId).get().catch(() => null);
  const ride = rideCur && rideCur.data ? rideCur.data : null;
  if (!ride) {
    return { ok: false, message: "行程不存在" };
  }
  const rel = await db
    .collection("booking_applications")
    .where({
      ride_id: rideId,
      status: db.command.in(["accepted", "boarded"]),
      applicant_openid: db.command.in([fromOpenid, toOpenid]),
      publisher_openid: db.command.in([fromOpenid, toOpenid])
    })
    .count()
    .catch(() => ({ total: 0 }));
  if (!rel || Number(rel.total) <= 0) {
    return { ok: false, message: "仅可在已通过/已上车的行程中评价" };
  }

  const dup = await db
    .collection("user_ratings")
    .where({
      from_openid: fromOpenid,
      to_openid: toOpenid,
      ride_id: rideId
    })
    .count()
    .catch(() => ({ total: 0 }));
  if (dup && Number(dup.total) > 0) {
    return { ok: false, message: "该行程已评价过对方" };
  }

  await db.collection("user_ratings").add({
    data: {
      from_openid: fromOpenid,
      to_openid: toOpenid,
      ride_id: rideId,
      stars,
      comment,
      created_at: Date.now()
    }
  });
  return { ok: true };
};

