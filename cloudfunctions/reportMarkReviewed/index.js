const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

async function assertAdmin(openid) {
  const r = await db.collection("app_admins").where({ openid }).limit(1).get();
  const row = r.data && r.data[0] ? r.data[0] : null;
  return Boolean(row);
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

/**
 * @param {{ reportId?: string, result?: 'valid'|'invalid', reviewNote?: string, rideAction?: 'none'|'offline', targetAction?: 'none'|'warn'|'ban_publish_7d'|'ban_publish_30d' }} event
 */
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const me = String(OPENID || "").trim();
  if (!me) {
    return { ok: false, message: "未登录" };
  }
  const okAdmin = await assertAdmin(me);
  if (!okAdmin) {
    return { ok: false, message: "无权限" };
  }

  const reportId = String((event && event.reportId) || "").trim();
  const result = String((event && event.result) || "valid").trim();
  const rideAction = String((event && event.rideAction) || "none").trim();
  const targetAction = String((event && event.targetAction) || "none").trim();
  const reviewNote = String((event && event.reviewNote) || "")
    .trim()
    .slice(0, 200);
  if (!reportId) {
    return { ok: false, message: "参数错误" };
  }
  if (result !== "valid" && result !== "invalid") {
    return { ok: false, message: "处理结果无效" };
  }
  if (rideAction !== "none" && rideAction !== "offline") {
    return { ok: false, message: "处置动作无效" };
  }
  if (
    targetAction !== "none" &&
    targetAction !== "warn" &&
    targetAction !== "ban_publish_7d" &&
    targetAction !== "ban_publish_30d"
  ) {
    return { ok: false, message: "被举报人处置无效" };
  }
  if (!reviewNote) {
    return { ok: false, message: "请填写处理说明" };
  }

  const coll = db.collection("user_reports");
  const cur = await coll.doc(reportId).get().catch(() => null);
  const row = cur && cur.data ? cur.data : null;
  if (!row) {
    return { ok: false, message: "记录不存在" };
  }
  if (row.reviewed === true) {
    return { ok: true };
  }

  const now = Date.now();
  const rideIdForLabel = String(row.ride_id || "").trim();
  const rideRowRes = rideIdForLabel ? await db.collection("rides").doc(rideIdForLabel).get().catch(() => null) : null;
  const rideRow = rideRowRes && rideRowRes.data ? rideRowRes.data : null;
  const rideLabel = formatRideLabel(rideIdForLabel, rideRow);
  const finalTargetAction = result === "valid" ? targetAction : "none";
  await coll.doc(reportId).update({
    data: {
      reviewed: true,
      review_result: result,
      review_note: reviewNote,
      ride_action: rideAction,
      target_action: finalTargetAction,
      reviewed_at: now,
      reviewer_openid: me
    }
  });

  let rideActionText = "仅记录";
  if (result === "valid" && rideAction === "offline") {
    const rideId = String(row.ride_id || "").trim();
    if (rideId) {
      const rideRef = db.collection("rides").doc(rideId);
      const rideCur = await rideRef.get().catch(() => null);
      const ride = rideCur && rideCur.data ? rideCur.data : null;
      if (ride && String(ride.status || "") === "active") {
        await rideRef.update({
          data: {
            status: "inactive",
            trip_status: "cancelled",
            cancel_reason: "管理员处理举报后下架",
            updated_at: now
          }
        });
      }
    }
    rideActionText = "已下架该行程";
  }

  let targetActionText = "仅记录";
  if (result === "valid" && finalTargetAction === "warn") {
    targetActionText = "警告";
  } else if (result === "valid" && finalTargetAction === "ban_publish_7d") {
    targetActionText = "限制发布 7 天";
  } else if (result === "valid" && finalTargetAction === "ban_publish_30d") {
    targetActionText = "限制发布 30 天";
  }

  const targetOpenid = String(row.target_openid || "").trim();
  if (targetOpenid && result === "valid" && (finalTargetAction === "ban_publish_7d" || finalTargetAction === "ban_publish_30d")) {
    const ms = finalTargetAction === "ban_publish_30d" ? 30 * 24 * 3600 * 1000 : 7 * 24 * 3600 * 1000;
    const until = now + ms;
    const prof = db.collection("user_profiles");
    const q = await prof.where({ openid: targetOpenid }).limit(1).get().catch(() => ({ data: [] }));
    const rowP = q && Array.isArray(q.data) && q.data[0] ? q.data[0] : null;
    if (rowP && rowP._id) {
      await prof.doc(String(rowP._id)).update({
        data: {
          publish_block_until: until,
          publish_block_reason: `举报处理：${reviewNote}`.slice(0, 200),
          updated_at: now
        }
      });
    } else {
      await prof.add({
        data: {
          openid: targetOpenid,
          nickname: "",
          avatarUrl: "",
          publish_block_until: until,
          publish_block_reason: `举报处理：${reviewNote}`.slice(0, 200),
          created_at: now,
          updated_at: now
        }
      });
    }
  }

  const reporterOpenid = String(row.reporter_openid || "").trim();
  if (reporterOpenid) {
    const okText = result === "valid" ? "已确认违规并记录处理" : "暂未发现违规";
    await db.collection("system_notices").add({
      data: {
        type: "report_result",
        target_openid: reporterOpenid,
        from_openid: me,
        title: "举报处理结果",
        body: `你提交的举报（${rideLabel}）${okText}。行程处置：${rideActionText}；被举报人处置：${targetActionText}。说明：${reviewNote}`,
        target_url: String(row.ride_id || "")
          ? `/pages/detail/detail?id=${encodeURIComponent(String(row.ride_id || ""))}`
          : "/pages/messages/messages",
        related_ride_id: String(row.ride_id || ""),
        related_report_id: reportId,
        created_at: now
      }
    });
  }
  if (targetOpenid && result === "valid") {
    await db.collection("system_notices").add({
      data: {
        type: "report_penalty",
        target_openid: targetOpenid,
        from_openid: me,
        title: "行程被举报处理",
        body: `你的${rideLabel}被判定存在问题。行程处置：${rideActionText}；账号处置：${targetActionText}。说明：${reviewNote}`,
        target_url: "/pages/profile/profile",
        related_ride_id: String(row.ride_id || ""),
        related_report_id: reportId,
        created_at: now
      }
    });
  }
  return { ok: true };
};
