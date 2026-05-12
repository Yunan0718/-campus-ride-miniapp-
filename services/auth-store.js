
const SESSION_KEY = "campus_auth_session_v1";

function cloudErrToText(err) {
  const msg = String((err && err.errMsg) || "").trim();
  const detail = String((err && err.message) || "").trim();
  const all = `${msg} ${detail}`;
  if (all.includes("FUNCTION_NOT_FOUND") || all.includes("FunctionName parameter could not be found")) {
    return "未找到云函数 login，请在当前环境部署后再试";
  }
  if (all.includes("-501001") || all.includes("ENV_NOTEXIST")) {
    return "云环境不可用，请确认云开发环境已正确配置";
  }
  if (all.includes("permission denied") || all.includes("auth deny")) {
    return "当前账号无云函数调用权限，请联系环境管理员授权";
  }
  if (all.includes("network")) {
    return "网络异常，请稍后重试";
  }
  return msg || "云函数调用失败";
}

function sanitizeSession(raw) {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const openid = String(raw.openid || "").trim();
  if (!openid) {
    return null;
  }
  return {
    openid,
    nickname: String(raw.nickname || "").trim().slice(0, 32),
    avatarUrl: String(raw.avatarUrl || "").trim(),
    loginAt: Number(raw.loginAt) || Date.now()
  };
}

function getSession() {
  try {
    const raw = wx.getStorageSync(SESSION_KEY);
    return sanitizeSession(raw);
  } catch {
    return null;
  }
}

function setSession(session) {
  const safe = sanitizeSession(session);
  if (!safe) {
    return false;
  }
  wx.setStorageSync(SESSION_KEY, safe);
  return true;
}

function isLoggedIn() {
  return Boolean(getSession());
}

function getOpenid() {
  const s = getSession();
  return s ? s.openid : "";
}

function logout() {
  try {
    wx.removeStorageSync(SESSION_KEY);
  } catch {}
}

function getCurrentRouteWithQuery() {
  const pages = getCurrentPages();
  if (!pages.length) {
    return "/pages/index/index";
  }
  const cur = pages[pages.length - 1];
  const route = `/${cur.route || "pages/index/index"}`;
  const options = cur.options || {};
  const keys = Object.keys(options);
  if (!keys.length) {
    return route;
  }
  const query = keys
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(options[k]))}`)
    .join("&");
  return `${route}?${query}`;
}

function goLogin(reason, redirectUrl) {
  const safeReason = String(reason || "").trim().slice(0, 80);
  const redirect = String(redirectUrl || "").trim() || getCurrentRouteWithQuery();
  const url = `/pages/login/login?reason=${encodeURIComponent(safeReason)}&redirect=${encodeURIComponent(redirect)}`;
  wx.navigateTo({
    url,
    fail: () => wx.showToast({ title: "无法打开登录页", icon: "none" })
  });
}

function ensureLogin(opts) {
  if (isLoggedIn()) {
    return true;
  }
  const options = opts || {};
  goLogin(options.reason || "该功能需要先登录", options.redirectUrl);
  return false;
}

function loginByCloud(profile) {
  return new Promise((resolve, reject) => {
    if (!wx.cloud || typeof wx.cloud.callFunction !== "function") {
      reject(new Error("请先开启云开发能力"));
      return;
    }
    wx.cloud.callFunction({
      name: "login",
      data: {},
      success: (res) => {
        const result = (res && res.result) || {};
        const openid = String(result.openid || "").trim();
        if (!openid) {
          reject(new Error("未获取到 openid"));
          return;
        }
        const ok = setSession({
          openid,
          nickname: profile && profile.nickname,
          avatarUrl: profile && profile.avatarUrl,
          loginAt: Date.now()
        });
        if (!ok) {
          reject(new Error("登录态保存失败"));
          return;
        }
        resolve(getSession());
      },
      fail: (err) => {
        reject(new Error(cloudErrToText(err)));
      }
    });
  });
}

function loginWithWechatProfile() {
  return loginByCloud({
    nickname: "",
    avatarUrl: ""
  });
}

module.exports = {
  getSession,
  isLoggedIn,
  getOpenid,
  setSession,
  logout,
  ensureLogin,
  loginByCloud,
  loginWithWechatProfile
};
