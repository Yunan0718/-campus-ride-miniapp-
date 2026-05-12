const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const openid = String(OPENID || "").trim();
  if (!openid) {
    return { ok: false, message: "未登录" };
  }

  const payload = event && typeof event === "object" ? event : {};
  const patch = payload.patch && typeof payload.patch === "object" ? payload.patch : {};
  const nickname =
    patch.nickname === undefined ? undefined : String(patch.nickname || "").trim().slice(0, 32);
  const avatarUrl =
    patch.avatarUrl === undefined ? undefined : String(patch.avatarUrl || "").trim().slice(0, 500);
  if (nickname === undefined && avatarUrl === undefined) {
    return { ok: false, message: "无更新字段" };
  }

  const db = cloud.database();
  const coll = db.collection("user_profiles");
  const now = Date.now();
  const q = await coll.where({ openid }).limit(1).get();
  const row = q && q.data && q.data[0] ? q.data[0] : null;

  if (!row) {
    await coll.add({
      data: {
        openid,
        nickname: nickname || "",
        avatarUrl: avatarUrl || "",
        created_at: now,
        updated_at: now
      }
    });
    return { ok: true };
  }

  const update = { updated_at: now };
  if (nickname !== undefined) update.nickname = nickname;
  if (avatarUrl !== undefined) update.avatarUrl = avatarUrl;
  await coll.doc(String(row._id)).update({ data: update });
  return { ok: true };
};

