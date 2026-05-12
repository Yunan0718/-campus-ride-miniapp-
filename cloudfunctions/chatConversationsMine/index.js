const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/**
 * 当前用户参与的会话列表（服务端查询，避免客户端 DB 超时）
 */
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, list: [] };
  }
  const db = cloud.database();
  const res = await db
    .collection("chat_conversations")
    .where({
      participants: db.command.all([openid])
    })
    .orderBy("updatedAt", "desc")
    .limit(300)
    .get()
    .catch(() => ({ data: [] }));
  const rows = Array.isArray(res.data) ? res.data : [];
  function participantsOf(row) {
    const ps = Array.isArray(row && row.participants) ? row.participants : [];
    return ps.map((x) => String(x || "").trim()).filter(Boolean).sort();
  }
  function dedupeKeyOf(row) {
    const rideId = String((row && row.rideId) || "").trim();
    const ps = participantsOf(row);
    if (!rideId || ps.length < 2) {
      return "";
    }
    return `${rideId}__${ps.join("__")}`;
  }
  const convKeys = new Set(
    rows.map((r) => String((r && (r.convId || r._id)) || "").trim()).filter((x) => Boolean(x))
  );
  const existingThreadKeys = new Set(rows.map((r) => dedupeKeyOf(r)).filter(Boolean));

  // 兜底：部分历史消息可能存在 chat_messages，但对应会话文档缺失。
  const msgRes = await db
    .collection("chat_messages")
    .where(
      db.command.or([
        { fromOpenid: openid },
        { toOpenid: openid }
      ])
    )
    .orderBy("createdAt", "desc")
    .limit(200)
    .get()
    .catch(() => ({ data: [] }));
  const msgRows = Array.isArray(msgRes.data) ? msgRes.data : [];
  const openidSet = new Set();
  rows.forEach((r) => {
    const ps = Array.isArray(r && r.participants) ? r.participants : [];
    ps.forEach((x) => {
      const v = String(x || "").trim();
      if (v) openidSet.add(v);
    });
  });
  /** @type {Record<string, any>} */
  const fallbackMap = {};
  msgRows.forEach((m) => {
    const convId = String(m && m.convId ? m.convId : "").trim();
    if (!convId || convKeys.has(convId) || fallbackMap[convId]) {
      return;
    }
    const fromOpenid = String((m && m.fromOpenid) || "").trim();
    const toOpenid = String((m && m.toOpenid) || "").trim();
    if (fromOpenid) openidSet.add(fromOpenid);
    if (toOpenid) openidSet.add(toOpenid);
    const rideId = String((m && m.rideId) || "").trim();
    const threadKey =
      rideId && fromOpenid && toOpenid
        ? `${rideId}__${[fromOpenid, toOpenid].sort().join("__")}`
        : "";
    if (threadKey && existingThreadKeys.has(threadKey)) {
      return;
    }
    const t = Number((m && m.createdAt) || 0);
    fallbackMap[convId] = {
      _id: `fallback_${convId.slice(-28)}`,
      convId,
      rideId,
      participants: [fromOpenid, toOpenid].filter((x, i, arr) => x && arr.indexOf(x) === i),
      participant_labels: {},
      updatedAt: t,
      createdAt: t,
      lastText: String((m && m.text) || ""),
      lastAt: t,
      lastFrom: fromOpenid
    };
  });
  const openids = Array.from(openidSet).slice(0, 100);
  /** @type {Record<string, string>} */
  const nickMap = {};
  if (openids.length) {
    const profRes = await db
      .collection("user_profiles")
      .where({ openid: db.command.in(openids) })
      .limit(100)
      .get()
      .catch(() => ({ data: [] }));
    const profRows = Array.isArray(profRes.data) ? profRes.data : [];
    profRows.forEach((p) => {
      const oid = String((p && p.openid) || "").trim();
      const nick = String((p && p.nickname) || "").trim();
      if (oid && nick) {
        nickMap[oid] = nick.slice(0, 32);
      }
    });
  }
  const list = rows.concat(Object.values(fallbackMap)).map((row) => {
    const labels = row && typeof row.participant_labels === "object" ? { ...row.participant_labels } : {};
    const ps = Array.isArray(row && row.participants) ? row.participants : [];
    ps.forEach((x) => {
      const oid = String(x || "").trim();
      if (!oid) return;
      if (!labels[oid] && nickMap[oid]) {
        labels[oid] = nickMap[oid];
      }
    });
    return { ...row, participant_labels: labels };
  });
  /** @type {Record<string, any>} */
  const deduped = {};
  list.forEach((row) => {
    const key = dedupeKeyOf(row) || String((row && (row.convId || row._id)) || "").trim();
    if (!key) return;
    const prev = deduped[key];
    const rowTs = Number((row && row.updatedAt) || (row && row.lastAt) || 0);
    const prevTs = Number((prev && prev.updatedAt) || (prev && prev.lastAt) || 0);
    if (!prev || rowTs >= prevTs) {
      deduped[key] = row;
    }
  });
  const out = Object.values(deduped);
  const convIds = out
    .map((x) => String((x && (x.convId || x._id)) || "").trim())
    .filter(Boolean)
    .slice(0, 300);
  /** @type {Record<string, number>} */
  const readMap = {};
  if (convIds.length) {
    const readRes = await db
      .collection("user_chat_read_state")
      .where({
        openid,
        conv_id: db.command.in(convIds)
      })
      .limit(300)
      .get()
      .catch(() => ({ data: [] }));
    const readRows = Array.isArray(readRes.data) ? readRes.data : [];
    readRows.forEach((r) => {
      const cid = String((r && r.conv_id) || "").trim();
      const ts = Number((r && r.last_read_at) || 0);
      if (cid && Number.isFinite(ts) && ts > 0) {
        readMap[cid] = ts;
      }
    });
  }
  out.forEach((x) => {
    const cid = String((x && (x.convId || x._id)) || "").trim();
    if (cid && readMap[cid]) {
      x.readAt = readMap[cid];
    }
  });
  out.sort((a, b) => Number((b && b.updatedAt) || 0) - Number((a && a.updatedAt) || 0));
  return { ok: true, list: out };
};
