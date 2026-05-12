const authStore = require("../../services/auth-store.js");

function safeDecode(text) {
  const raw = String(text || "").trim();
  if (!raw) {
    return "";
  }
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

Page({
  data: {
    reason: "",
    redirect: "/pages/index/index",
    loading: false,
    agreed: true
  },

  onLoad(options) {
    const reason = safeDecode(options && options.reason);
    const redirect = safeDecode(options && options.redirect) || "/pages/index/index";
    this.setData({ reason, redirect });
  },

  onShow() {
    if (authStore.isLoggedIn()) {
      this.backAfterLogin();
    }
  },

  onDoLogin() {
    if (this.data.loading) {
      return;
    }
    if (!this.data.agreed) {
      wx.showToast({ title: "请先同意用户协议与隐私政策", icon: "none" });
      return;
    }
    this.setData({ loading: true });
    authStore
      .loginWithWechatProfile()
      .then(() => {
        wx.showToast({ title: "登录成功", icon: "success" });
        setTimeout(() => this.backAfterLogin(), 250);
      })
      .catch((err) => {
        const msg = err && err.message ? err.message : "登录失败";
        wx.showToast({ title: msg, icon: "none" });
      })
      .finally(() => this.setData({ loading: false }));
  },

  onClose() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.switchTab({ url: "/pages/index/index" });
  },

  onToggleAgree() {
    this.setData({ agreed: !this.data.agreed });
  },

  onOpenAgreement() {
    wx.navigateTo({ url: "/pages/agreement/agreement?from=settings" });
  },

  onOpenPrivacy() {
    wx.navigateTo({ url: "/pages/privacy/privacy" });
  },

  backAfterLogin() {
    const target = this.data.redirect || "/pages/index/index";
    if (target.startsWith("/pages/messages/") || target.startsWith("/pages/profile/") || target.startsWith("/pages/index/")) {
      wx.switchTab({
        url: target.startsWith("/pages/index/") ? "/pages/index/index" : target,
        fail: () => wx.reLaunch({ url: target })
      });
      return;
    }
    wx.redirectTo({
      url: target,
      fail: () => wx.reLaunch({ url: "/pages/index/index" })
    });
  }
});
