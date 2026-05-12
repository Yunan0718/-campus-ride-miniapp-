/**
 * 管理员名单（云集合 app_admins）；客户端缓存用于展示与权限判断
 */

const { callFunction } = require("./cloud-fn.js");

const CACHE_KEY = "campus_admin_cloud_cache_v1";

/**
 * @typedef {{ openid: string, is_super: boolean }} AdminRow
 */

/**
 * @returns {{ admins: AdminRow[], is_admin: boolean, is_super_admin: boolean, fetchedAt: number }}
 */
function readCache() {
  try {
    const raw = wx.getStorageSync(CACHE_KEY);
    if (raw && typeof raw === "object") {
      const admins = Array.isArray(raw.admins) ? raw.admins : [];
      return {
        admins: admins
          .filter((x) => x && typeof x.openid === "string")
          .map((x) => ({
            openid: String(x.openid),
            is_super: Boolean(x.is_super)
          })),
        is_admin: Boolean(raw.is_admin),
        is_super_admin: Boolean(raw.is_super_admin),
        fetchedAt: Number(raw.fetchedAt) || 0
      };
    }
  } catch {
    // ignore
  }
  return { admins: [], is_admin: false, is_super_admin: false, fetchedAt: 0 };
}

/**
 * @param {{ admins: AdminRow[], is_admin: boolean, is_super_admin: boolean }} payload
 */
function writeCache(payload) {
  wx.setStorageSync(CACHE_KEY, {
    admins: payload.admins,
    is_admin: payload.is_admin,
    is_super_admin: payload.is_super_admin,
    fetchedAt: Date.now()
  });
}

/**
 * 从云端刷新管理员缓存（首次部署后若集合为空，首个调用者会成为超级管理员，请尽快由负责人完成首启）
 * @returns {Promise<Record<string, unknown>>}
 */
function refreshFromCloud() {
  return callFunction("adminList", {}).then((r) => {
    if (r && r.ok) {
      writeCache({
        admins: Array.isArray(r.admins) ? r.admins : [],
        is_admin: Boolean(r.is_admin),
        is_super_admin: Boolean(r.is_super_admin)
      });
    }
    return r || { ok: false };
  });
}

/**
 * @param {string} openid
 */
function isAdmin(openid) {
  const oid = String(openid || "").trim();
  const c = readCache();
  return c.admins.some((a) => a.openid === oid);
}

/**
 * @param {string} openid
 */
function isSuperAdmin(openid) {
  const oid = String(openid || "").trim();
  const row = readCache().admins.find((a) => a.openid === oid);
  return Boolean(row && row.is_super);
}

/**
 * @param {string} currentOpenid
 * @returns {{ openid: string, isSuper: boolean, canRemove: boolean }[]}
 */
function listAdminsForView(currentOpenid) {
  const me = String(currentOpenid || "").trim();
  const superMe = isSuperAdmin(me);
  return readCache().admins.map((a) => ({
    openid: a.openid,
    isSuper: Boolean(a.is_super),
    canRemove: superMe && !isSuperAdmin(a.openid)
  }));
}

/**
 * @param {string} operatorOpenid
 * @param {string} targetOpenid
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
function addAdmin(operatorOpenid, targetOpenid) {
  const me = String(operatorOpenid || "").trim();
  if (!isSuperAdmin(me)) {
    return Promise.resolve({ ok: false, message: "仅超级管理员可添加" });
  }
  const oid = String(targetOpenid || "").trim();
  if (!oid) {
    return Promise.resolve({ ok: false, message: "请输入 openid" });
  }
  return callFunction("adminAdd", { targetOpenid: oid }).then((r) => {
    if (r && r.ok) {
      return refreshFromCloud().then(() => ({ ok: true }));
    }
    return { ok: false, message: String((r && r.message) || "添加失败") };
  });
}

/**
 * @param {string} operatorOpenid
 * @param {string} targetOpenid
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
function removeAdmin(operatorOpenid, targetOpenid) {
  const me = String(operatorOpenid || "").trim();
  if (!isSuperAdmin(me)) {
    return Promise.resolve({ ok: false, message: "仅超级管理员可移除" });
  }
  const oid = String(targetOpenid || "").trim();
  if (!oid) {
    return Promise.resolve({ ok: false, message: "参数错误" });
  }
  return callFunction("adminRemove", { targetOpenid: oid }).then((r) => {
    if (r && r.ok) {
      return refreshFromCloud().then(() => ({ ok: true }));
    }
    return { ok: false, message: String((r && r.message) || "移除失败") };
  });
}

/**
 * @deprecated 仅兼容旧调用名，请使用 listAdminsForView
 * @param {string} currentOpenid
 */
function listAdmins(currentOpenid) {
  return listAdminsForView(currentOpenid).map((x) => x.openid);
}

function getSuperAdminOpenid() {
  const row = readCache().admins.find((a) => a.is_super);
  return row ? row.openid : "";
}

module.exports = {
  refreshFromCloud,
  isAdmin,
  isSuperAdmin,
  listAdmins,
  listAdminsForView,
  addAdmin,
  removeAdmin,
  getSuperAdminOpenid
};
