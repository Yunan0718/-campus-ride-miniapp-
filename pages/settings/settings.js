const prefsStore = require("../../services/prefs-store.js");
const homeListCache = require("../../utils/home-list-cache.js");
const rideService = require("../../services/rideService.js");
const adminStore = require("../../services/admin-store.js");
const authStore = require("../../services/auth-store.js");
const chatReadStore = require("../../services/chat-read-store.js");
const { refreshMessageBadge } = require("../../utils/tabbar-badge.js");

Page({
  data: {
    blacklist: [],
    currentOpenid: "",
    openidDisplay: "",
    isAdmin: false,
    isSuperAdmin: false,
    isLoggedIn: false,
    blockAppealText: "",
    showDeleteConfirmOverlay: false,
    deleteConfirmCountdown: 0
  },

  _deleteConfirmTimer: null,

  onShow() {
    const raw = prefsStore.getBlacklist();
    const blacklist = raw.map((openid) => ({
      openid,
      display: String(openid).length > 12 ? `…${String(openid).slice(-10)}` : openid
    }));
    const currentOpenid = rideService.ensureOpenId();
    this.setData({
      blacklist,
      currentOpenid,
      openidDisplay: currentOpenid
        ? String(currentOpenid).length > 14
          ? `…${String(currentOpenid).slice(-12)}`
          : currentOpenid
        : "未登录",
      isAdmin: authStore.isLoggedIn() ? adminStore.isAdmin(currentOpenid) : false,
      isSuperAdmin: authStore.isLoggedIn() ? adminStore.isSuperAdmin(currentOpenid) : false,
      isLoggedIn: authStore.isLoggedIn()
    });
    if (authStore.isLoggedIn()) {
      adminStore.refreshFromCloud().then(() => {
        this.setData({
          isAdmin: adminStore.isAdmin(currentOpenid),
          isSuperAdmin: adminStore.isSuperAdmin(currentOpenid)
        });
      });
    }
  },

  onUnload() {
    this.clearDeleteConfirmTimer();
  },

  onHide() {
    this.clearDeleteConfirmTimer();
    if (this.data.showDeleteConfirmOverlay) {
      this.setData({ showDeleteConfirmOverlay: false, deleteConfirmCountdown: 0 });
    }
  },

  clearDeleteConfirmTimer() {
    if (this._deleteConfirmTimer) {
      clearInterval(this._deleteConfirmTimer);
      this._deleteConfirmTimer = null;
    }
  },

  openDeleteSecondConfirm() {
    this.clearDeleteConfirmTimer();
    this.setData({
      showDeleteConfirmOverlay: true,
      deleteConfirmCountdown: 5
    });
    this._deleteConfirmTimer = setInterval(() => {
      const cur = Number(this.data.deleteConfirmCountdown) || 0;
      if (cur <= 1) {
        this.clearDeleteConfirmTimer();
        this.setData({ deleteConfirmCountdown: 0 });
        return;
      }
      this.setData({ deleteConfirmCountdown: cur - 1 });
    }, 1000);
  },

  closeDeleteSecondConfirm() {
    this.clearDeleteConfirmTimer();
    this.setData({
      showDeleteConfirmOverlay: false,
      deleteConfirmCountdown: 0
    });
  },

  onConfirmDataDeletionFinal() {
    const left = Number(this.data.deleteConfirmCountdown) || 0;
    if (left > 0) {
      wx.showToast({ title: `请等待 ${left}s`, icon: "none" });
      return;
    }
    this.closeDeleteSecondConfirm();
    wx.showLoading({ title: "处理中", mask: true });
    wx.cloud
      .callFunction({
        name: "userDataDelete",
        data: {}
      })
      .then((resp) => {
        wx.hideLoading();
        const out = resp && resp.result ? resp.result : {};
        if (!out.ok) {
          wx.showToast({ title: out.message || "处理失败", icon: "none" });
          return;
        }
        authStore.logout();
        try {
          wx.clearStorageSync();
        } catch {}
        chatReadStore.clearAll();
        refreshMessageBadge();
        wx.showModal({
          title: "处理完成",
          content: "你的数据删除请求已执行完成，请重新登录后继续使用。",
          showCancel: false,
          success: () => {
            this.onShow();
          }
        });
      })
      .catch(() => {
        wx.hideLoading();
        wx.showToast({ title: "处理失败，请稍后重试", icon: "none" });
      });
  },

  onRemove(e) {
    const oid = e.currentTarget.dataset.oid;
    prefsStore.removeBlacklist(String(oid || ""));
    homeListCache.clear();
    this.onShow();
    wx.showToast({ title: "已移除", icon: "none" });
  },

  openAgreement() {
    wx.navigateTo({ url: "/pages/agreement/agreement?from=settings" });
  },

  openPrivacy() {
    wx.navigateTo({ url: "/pages/privacy/privacy" });
  },

  openAdmin() {
    wx.navigateTo({ url: "/pages/admin/admin" });
  },

  onBlockAppealInput(e) {
    this.setData({ blockAppealText: String(e.detail.value || "") });
  },

  onSubmitBlockAppeal() {
    const detail = String(this.data.blockAppealText || "").trim();
    if (detail.length < 5) {
      wx.showToast({ title: "请至少填写 5 个字", icon: "none" });
      return;
    }
    wx.cloud
      .callFunction({
        name: "blockAppealSubmit",
        data: { detail }
      })
      .then((res) => {
        const out = res && res.result ? res.result : {};
        if (!out.ok) {
          wx.showToast({ title: out.message || "提交失败", icon: "none" });
          return;
        }
        this.setData({ blockAppealText: "" });
        wx.showToast({ title: "申诉已提交", icon: "none" });
      })
      .catch(() => wx.showToast({ title: "提交失败", icon: "none" }));
  },

  onCopyOpenid() {
    const oid = String(this.data.currentOpenid || "").trim();
    if (!oid) {
      wx.showToast({ title: "openid 为空", icon: "none" });
      return;
    }
    wx.setClipboardData({
      data: oid,
      success: () => wx.showToast({ title: "已复制", icon: "success" }),
      fail: () => wx.showToast({ title: "复制失败", icon: "none" })
    });
  },

  onGoLogin() {
    authStore.ensureLogin({
      reason: "请先登录后查看账号信息",
      redirectUrl: "/pages/settings/settings"
    });
  },

  onLogout() {
    if (!authStore.isLoggedIn()) {
      wx.showToast({ title: "当前未登录", icon: "none" });
      return;
    }
    wx.showModal({
      title: "退出登录",
      content: "退出后将只能查看首页基础信息，确认继续？",
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        authStore.logout();
        chatReadStore.clearAll();
        refreshMessageBadge();
        this.onShow();
        wx.showToast({ title: "已退出", icon: "none" });
      }
    });
  },

  onRequestDataDeletion() {
    const oid = String(this.data.currentOpenid || "").trim();
    if (!oid) {
      authStore.ensureLogin({
        reason: "提交删除/注销申请需要先登录",
        redirectUrl: "/pages/settings/settings"
      });
      return;
    }
    wx.showModal({
      title: "确认删除/注销",
      content: "该操作会删除你的认证资料、聊天消息、申请记录等个人数据，且不可恢复。是否继续？",
      confirmColor: "#cf1322",
      success: (res) => {
        if (!res.confirm) return;
        wx.showModal({
          title: "二次确认",
          content: "请再次确认执行数据删除与账号注销。下一步需等待 5 秒后才能确认。",
          confirmColor: "#cf1322",
          success: (res2) => {
            if (!res2.confirm) return;
            this.openDeleteSecondConfirm();
          }
        });
      }
    });
  }
});
