const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const blocker = String(OPENID || "").trim();
  if (!blocker) {
    return { ok: false, message: "未登录" };
  }
  const payload = event && typeof event === "object" ? event : {};
  const blocked = String(payload.blockedOpenid || "").trim();
  if (!blocked || blocked === blocker) {
    return { ok: false, message: "参数错误" };
  }
  const now = Date.now();
  const key = `blk__${blocker}__${blocked}`;
  await db
    .collection("user_blocks")
    .doc(key)
    .set({
      data: {
        _id: key,
        blocker_openid: blocker,
        blocked_openid: blocked,
        created_at: now
      }
    })
    .catch(() =>
      db.collection("user_blocks").doc(key).update({
        data: { created_at: now }
      })
    );
  return { ok: true };
};

