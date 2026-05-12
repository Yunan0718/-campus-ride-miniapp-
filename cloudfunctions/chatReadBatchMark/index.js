const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) return { ok: false, message: "未登录" };
  const payload = event && typeof event === "object" ? event : {};
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) return { ok: true, updated: 0 };
  const db = cloud.database();
  let updated = 0;
  for (const it of items.slice(0, 300)) {
    const convId = String(it && it.convId ? it.convId : "").trim();
    const ts = Number(it && it.lastReadAt);
    if (!convId || !Number.isFinite(ts) || ts <= 0) continue;
    const docId = `read__${openid}__${convId}`.slice(0, 180);
    const ref = db.collection("user_chat_read_state").doc(docId);
    const cur = await ref.get().catch(() => null);
    const prev = cur && cur.data ? Number(cur.data.last_read_at || 0) : 0;
    if (prev >= ts) continue;
    await ref
      .set({
        data: {
          _id: docId,
          openid,
          conv_id: convId,
          last_read_at: ts,
          updated_at: Date.now()
        }
      })
      .catch(() => {});
    updated += 1;
  }
  return { ok: true, updated };
};

