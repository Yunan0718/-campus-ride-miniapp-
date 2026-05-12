const KEY = "campus_user_profile_v1";
const PROFILE_FETCH_TTL = 30000;
let lastFetchAt = 0;
let inFlightFetch = null;

/**
 * @typedef {{ nickname: string, avatarUrl: string }} UserProfile
 */

/**
 * @returns {UserProfile}
 */
function getLocalProfile() {
  try {
    const raw = wx.getStorageSync(KEY);
    if (raw && typeof raw === "object") {
      return {
        nickname: typeof raw.nickname === "string" ? raw.nickname : "",
        avatarUrl: typeof raw.avatarUrl === "string" ? raw.avatarUrl : ""
      };
    }
  } catch {
    // ignore
  }
  return { nickname: "", avatarUrl: "" };
}

/**
 * @param {Partial<UserProfile>} patch
 */
function setLocalProfile(patch) {
  const cur = getLocalProfile();
  wx.setStorageSync(KEY, {
    nickname: patch.nickname !== undefined ? String(patch.nickname) : cur.nickname,
    avatarUrl: patch.avatarUrl !== undefined ? String(patch.avatarUrl) : cur.avatarUrl
  });
}

/**
 * 仅写本地缓存（用于昵称输入防抖，避免每键一次云函数）
 * @param {Partial<UserProfile>} patch
 */
function patchLocalProfile(patch) {
  setLocalProfile({
    nickname: patch.nickname !== undefined ? String(patch.nickname).slice(0, 32) : undefined,
    avatarUrl: patch.avatarUrl !== undefined ? String(patch.avatarUrl) : undefined
  });
}

function cloudPathForAvatar(openid) {
  const now = Date.now();
  const rand = Math.floor(Math.random() * 1000000);
  return `avatars/${openid}/${now}_${rand}.jpg`;
}

function getProfile() {
  const local = getLocalProfile();
  const now = Date.now();
  if (now - lastFetchAt < PROFILE_FETCH_TTL) {
    return Promise.resolve(local);
  }
  if (inFlightFetch) {
    return inFlightFetch;
  }
  inFlightFetch = wx.cloud
    .callFunction({ name: "profileGet", data: {} })
    .then((res) => {
      const out = res && res.result ? res.result : {};
      if (!out.ok || !out.profile) return local;
      const p = {
        nickname: String(out.profile.nickname || ""),
        avatarUrl: String(out.profile.avatarUrl || "")
      };
      setLocalProfile(p);
      lastFetchAt = Date.now();
      return p;
    })
    .catch(() => local)
    .finally(() => {
      inFlightFetch = null;
    });
  return inFlightFetch;
}

function setProfile(patch) {
  const localPatch = {};
  if (patch.nickname !== undefined) {
    localPatch.nickname = String(patch.nickname).slice(0, 32);
  }
  if (patch.avatarUrl !== undefined) {
    localPatch.avatarUrl = String(patch.avatarUrl);
  }
  setLocalProfile(localPatch);
  return wx.cloud
    .callFunction({
      name: "profileUpsert",
      data: {
        patch: {
          nickname: localPatch.nickname,
          avatarUrl: localPatch.avatarUrl
        }
      }
    })
    .then((res) => {
      const ok = Boolean(res && res.result && res.result.ok);
      if (ok) {
        lastFetchAt = Date.now();
      }
      return ok;
    })
    .catch(() => false);
}

function setAvatarFromTempFile(tempFilePath, openid) {
  const oid = String(openid || "").trim();
  const filePath = String(tempFilePath || "").trim();
  if (!oid || !filePath) {
    return Promise.resolve({ ok: false, message: "参数错误" });
  }
  return wx.cloud
    .uploadFile({
      cloudPath: cloudPathForAvatar(oid),
      filePath
    })
    .then((res) => {
      const fileID = res && res.fileID ? String(res.fileID) : "";
      if (!fileID) {
        return { ok: false, message: "上传失败" };
      }
      return setProfile({ avatarUrl: fileID }).then((ok) => ({
        ok,
        avatarUrl: fileID
      }));
    })
    .catch(() => ({ ok: false, message: "上传失败" }));
}

module.exports = {
  getProfile,
  getLocalProfile,
  patchLocalProfile,
  setProfile,
  setAvatarFromTempFile
};
