const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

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
  const applicationId = String(payload.applicationId || "").trim();
  const next = String(payload.next || "").trim();
  const rideId = String(payload.rideId || "").trim();
  if (!applicationId || !rideId) return { ok: false, message: "参数错误" };
  if (next !== "accepted" && next !== "rejected" && next !== "boarded") return { ok: false, message: "参数错误" };

  const db = cloud.database();
  const transactionResult = await db
    .runTransaction(async (t) => {
      const appRef = t.collection("booking_applications").doc(applicationId);
      const cur = await appRef.get();
      const row = cur && cur.data ? cur.data : null;
      if (!row || String(row.publisher_openid) !== openid) {
        throw new Error("无权限");
      }
      if (String(row.ride_id) !== rideId) {
        throw new Error("参数错误");
      }

      const now = Date.now();
      const applicantOpenid = String(row.applicant_openid || "").trim();
      const autoRejected = [];

      if (next === "accepted") {
        if (String(row.status) !== "pending") {
          throw new Error("记录不存在或已处理");
        }
        const seats = Math.max(1, Math.floor(Number(row.seats) || 1));
        const rideRef = t.collection("rides").doc(rideId);
        const rideCur = await rideRef.get();
        const ride = rideCur && rideCur.data ? rideCur.data : null;
        if (!ride || String(ride.openid) !== openid || String(ride.status) !== "active") {
          throw new Error("行程不可用");
        }
        const tripStatus = String(ride.trip_status || "open");
        if (tripStatus !== "open") {
          throw new Error("当前行程不可申请");
        }
        const curLeft = Math.max(0, Math.floor(Number(ride.seats_left) || 0));
        if (seats > curLeft) {
          throw new Error("余座不足");
        }

        const nextLeft = Math.max(0, curLeft - seats);
        await appRef.update({
          data: {
            status: "accepted",
            resolved_at: now,
            updated_at: now
          }
        });
        const ridePatch = {
          seats_left: nextLeft,
          updated_at: now,
          trip_status: nextLeft <= 0 ? "full" : "open"
        };
        await rideRef.update({ data: ridePatch });

        if (nextLeft <= 0) {
          const pendingRes = await t
            .collection("booking_applications")
            .where({
              ride_id: rideId,
              publisher_openid: openid,
              status: "pending",
              _id: db.command.neq(applicationId)
            })
            .limit(100)
            .get();
          const pendingRows = Array.isArray(pendingRes && pendingRes.data) ? pendingRes.data : [];
          for (const p of pendingRows) {
            const rowId = String(p && p._id ? p._id : "");
            if (!rowId) continue;
            await t
              .collection("booking_applications")
              .doc(rowId)
              .update({
                data: {
                  status: "rejected",
                  resolved_at: now,
                  updated_at: now
                }
              });
            autoRejected.push({
              applicationId: rowId,
              applicantOpenid: String(p && p.applicant_openid ? p.applicant_openid : "").trim()
            });
          }
        }
        return { applicantOpenid, autoRejected };
      }

      if (next === "boarded") {
        if (String(row.status) !== "accepted") {
          throw new Error("仅可确认已通过申请的乘客上车");
        }
      } else if (String(row.status) !== "pending") {
        throw new Error("记录不存在或已处理");
      }

      await appRef.update({
        data: {
          status: next,
          resolved_at: now,
          updated_at: now
        }
      });
      return { applicantOpenid, autoRejected };
    })
    .catch((err) => {
      const msg = String((err && err.message) || "").trim();
      return { ok: false, message: msg || "处理失败" };
    });

  if (!transactionResult || transactionResult.ok === false) {
    return { ok: false, message: (transactionResult && transactionResult.message) || "处理失败" };
  }

  const now = Date.now();
  const rideRowRes = await db.collection("rides").doc(rideId).get().catch(() => null);
  const rideRow = rideRowRes && rideRowRes.data ? rideRowRes.data : null;
  const rideLabel = formatRideLabel(rideId, rideRow);
  const decisionText = next === "accepted" ? "已通过" : next === "boarded" ? "已确认上车" : "未通过";
  const applicantOpenid = String(transactionResult.applicantOpenid || "").trim();
  if (applicantOpenid) {
    await db.collection("system_notices").add({
      data: {
        type: "booking_result",
        target_openid: applicantOpenid,
        from_openid: openid,
        title: `你的拼车申请${decisionText}`,
        body: `${rideLabel} 的申请结果：${decisionText}`,
        target_url: `/pages/detail/detail?id=${encodeURIComponent(rideId)}`,
        related_ride_id: rideId,
        related_application_id: applicationId,
        created_at: now
      }
    });
  }

  try {
    await cloud.callFunction({
      name: "subscribeNotify",
      data: {
        kind: "apply_result",
        rideId,
        applicationId
      }
    });
  } catch (_) {}

  const autoRejected = Array.isArray(transactionResult.autoRejected) ? transactionResult.autoRejected : [];
  if (autoRejected.length) {
    await Promise.all(
      autoRejected.map((x) => {
        const targetOpenid = String(x && x.applicantOpenid ? x.applicantOpenid : "").trim();
        const rowId = String(x && x.applicationId ? x.applicationId : "").trim();
        return Promise.all([
          targetOpenid
            ? db.collection("system_notices").add({
                data: {
                  type: "booking_result",
                  target_openid: targetOpenid,
                  from_openid: openid,
                  title: "你的拼车申请未通过",
                  body: `${rideLabel} 已满员，申请自动结束`,
                  target_url: `/pages/detail/detail?id=${encodeURIComponent(rideId)}`,
                  related_ride_id: rideId,
                  related_application_id: rowId,
                  created_at: Date.now()
                }
              })
            : Promise.resolve(),
          rowId
            ? cloud
                .callFunction({
                  name: "subscribeNotify",
                  data: {
                    kind: "apply_result",
                    rideId,
                    applicationId: rowId,
                    resultLabel: "未通过（已满员）"
                  }
                })
                .catch(() => {})
            : Promise.resolve()
        ]);
      })
    );
  }

  return { ok: true };
};

