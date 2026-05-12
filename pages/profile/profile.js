const rideService = require("../../services/rideService.js");
const homeListCache = require("../../utils/home-list-cache.js");
const messageCenter = require("../../utils/message-center.js");
const { refreshMessageBadge } = require("../../utils/tabbar-badge.js");
const ratingStore = require("../../services/rating-store.js");
const certStore = require("../../services/cert-store.js");
const driverCertStore = require("../../services/driver-cert-store.js");
const profileStore = require("../../services/profile-store.js");
const bookingStore = require("../../services/booking-store.js");
const authStore = require("../../services/auth-store.js");

/**
 * @param {object} r
 */
/**
 * 展示用昵称：云端 / 本地缓存优先，否则用登录时微信昵称
 * @param {string} cloudNick
 * @param {string} localNick
 * @param {string} wechatNick
 */
function pickDisplayNickname(cloudNick, localNick, wechatNick) {
  const c = String(cloudNick || "").trim();
  if (c) {
    return c.slice(0, 32);
  }
  const l = String(localNick || "").trim();
  if (l) {
    return l.slice(0, 32);
  }
  const w = String(wechatNick || "").trim();
  return w.slice(0, 32);
}

/**
 * @returns {string}
 */
function wechatNickFromSession() {
  const s = authStore.getSession();
  if (!s || typeof s.nickname !== "string") {
    return "";
  }
  return String(s.nickname).trim().slice(0, 32);
}

function mapTripLabel(r) {
  const ts = r.trip_status || "open";
  if (r.status === "inactive") {
    if (ts === "cancelled") {
      return "已取消";
    }
    if (ts === "completed") {
      return "已完成";
    }
    return "已下架";
  }
  if (ts === "full") {
    return "已满员";
  }
  return "进行中";
}

function formatRideLabel(ride) {
  const row = ride && typeof ride === "object" ? ride : {};
  const rideNo = String(row.rideNo || row.ride_no || "").trim();
  if (rideNo) return rideNo;
  const routeLine = String(row.routeLine || "").trim();
  if (routeLine) return routeLine;
  const id = String(row.id || "").trim();
  return `行程${id.slice(-6)}`;
}

/**
 * 受控并发，避免一次性并发过高造成页面卡顿
 * @template T,U
 * @param {T[]} list
 * @param {number} limit
 * @param {(item:T, index:number)=>Promise<U>} mapper
 * @returns {Promise<U[]>}
 */
function mapWithLimit(list, limit, mapper) {
  const arr = Array.isArray(list) ? list : [];
  const max = Math.max(1, Number(limit) || 1);
  const ret = new Array(arr.length);
  let next = 0;
  const workers = new Array(Math.min(max, arr.length)).fill(0).map(async () => {
    while (next < arr.length) {
      const i = next;
      next += 1;
      ret[i] = await mapper(arr[i], i);
    }
  });
  return Promise.all(workers).then(() => ret);
}

Page({
  data: {
    nickname: "",
    avatarUrl: "",
    creditStats: { count: 0, avg: 0, goodRate: 0 },
    studentCertHint: "",
    driverCertHint: "",
    rides: [],
    ridesLoading: false,
    ridesLoaded: false,
    cancelPanel: {
      show: false,
      rideId: "",
      reason: ""
    }
  },

  resetProtectedView() {
    this.setData({
      nickname: "",
      avatarUrl: "",
      creditStats: { count: 0, avg: 0, goodRate: 0 },
      studentCertHint: "",
      driverCertHint: "",
      rides: [],
      ridesLoading: false,
      ridesLoaded: false,
      cancelPanel: {
        show: false,
        rideId: "",
        reason: ""
      }
    });
  },

  onShow() {
    const ok = authStore.ensureLogin({
      reason: "我的页面需要先登录",
      redirectUrl: "/pages/profile/profile"
    });
    if (!ok) {
      this.resetProtectedView();
      if (typeof this.getTabBar === "function" && this.getTabBar()) {
        this.getTabBar().setData({ selected: 0 });
      }
      return;
    }
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    const viewToken = Date.now() + Math.random();
    this._viewToken = viewToken;
    refreshMessageBadge();
    rideService.init();
    const oid = rideService.ensureOpenId();
    ratingStore
      .statsForUser(oid)
      .then((stats) => {
        if (this._viewToken !== viewToken) {
          return;
        }
        this.setData({
          creditStats: stats || { count: 0, avg: 0, goodRate: 0 }
        });
      })
      .catch(() => {
        if (this._viewToken !== viewToken) {
          return;
        }
        this.setData({ creditStats: { count: 0, avg: 0, goodRate: 0 } });
      });
    Promise.all([certStore.getLatest(), driverCertStore.getLatest()]).then((pair) => {
      const studentLatest = Array.isArray(pair) ? pair[0] : null;
      const driverLatest = Array.isArray(pair) ? pair[1] : null;
      if (this._viewToken !== viewToken) {
        return;
      }
      let studentCertHint = "未完成学生认证";
      if (studentLatest) {
        if (studentLatest.status === "pending") {
          studentCertHint = "审核中";
        } else if (studentLatest.status === "approved") {
          studentCertHint = "已通过";
        } else {
          studentCertHint = "未通过，可重提";
        }
      }
      let driverCertHint = "未完成司机认证";
      if (driverLatest) {
        if (driverLatest.status === "pending") {
          driverCertHint = "审核中";
        } else if (driverLatest.status === "approved") {
          driverCertHint = "已通过";
        } else {
          driverCertHint = "未通过，可重提";
        }
      }
      this.setData({ studentCertHint, driverCertHint });
    });
    const localProfile = profileStore.getLocalProfile();
    const wxNick = wechatNickFromSession();
    const localNick = localProfile.nickname ? String(localProfile.nickname).trim() : "";
    this.setData({
      nickname: pickDisplayNickname("", localNick, wxNick),
      avatarUrl: localProfile.avatarUrl || ""
    });
    profileStore
      .getProfile()
      .then((p) => {
        if (this._viewToken !== viewToken) {
          return;
        }
        const cloudNick = p && typeof p.nickname === "string" ? p.nickname.trim() : "";
        this.setData({
          nickname: pickDisplayNickname(cloudNick, localNick, wxNick),
          avatarUrl: (p && p.avatarUrl) || localProfile.avatarUrl || ""
        });
      })
      .catch(() => {
        if (this._viewToken !== viewToken) {
          return;
        }
        this.setData({
          nickname: pickDisplayNickname("", localNick, wxNick),
          avatarUrl: localProfile.avatarUrl || ""
        });
      });
    this.loadMine(viewToken);
  },

  noop() {},

  loadMine(parentToken) {
    const oid = rideService.ensureOpenId();
    const token = parentToken || Date.now() + Math.random();
    this._mineToken = token;
    this.setData({ ridesLoading: true });
    rideService
      .listMine(oid)
      .then((raw) => {
        const rows = Array.isArray(raw) ? raw : [];
        return mapWithLimit(rows, 5, (r) =>
            bookingStore
              .listForRide(r.id)
              .then((apps) => ({
                ride: r,
                pendingCount: (apps || []).filter((x) => x.status === "pending").length
              }))
              .catch(() => ({ ride: r, pendingCount: 0 }))
        );
      })
      .then((pairs) => {
        if (this._mineToken !== token) {
          return;
        }
        const rides = (pairs || []).map(({ ride: r, pendingCount }) => {
          const ts = r.trip_status || "open";
          const activeListed = r.status === "active";
          const managing = activeListed && (ts === "open" || ts === "full");
          return {
            id: r.id,
            rideNo: String(r.ride_no || ""),
            routeLine: `${r.from} → ${r.to}`,
            departAt: r.depart_at,
            status: r.status,
            tripStatus: ts,
            statusText: mapTripLabel(r),
            cancelReason: r.cancel_reason || "",
            showPrimaryToolbar: managing,
            showDeleteOnly: !managing,
            canFull: activeListed && ts === "open",
            canReopen: activeListed && ts === "full",
            canComplete: activeListed && (ts === "open" || ts === "full"),
            canCancel: activeListed && (ts === "open" || ts === "full"),
            canOffline: activeListed,
            canEdit: managing,
            canManageApps: managing && r.role === "driver",
            pendingCount
          };
        });
        this.setData({ rides, ridesLoading: false, ridesLoaded: true });
      })
      .catch(() => {
        if (this._mineToken !== token) {
          return;
        }
        this.setData({ rides: [], ridesLoading: false, ridesLoaded: true });
      });
  },

  onNicknameInput(e) {
    const nickname = String(e.detail.value || "").slice(0, 32);
    this.setData({ nickname });
    profileStore.patchLocalProfile({ nickname });
    if (this._nicknameSyncTimer) {
      clearTimeout(this._nicknameSyncTimer);
    }
    this._nicknameSyncTimer = setTimeout(() => {
      this._nicknameSyncTimer = null;
      const v = String(this.data.nickname || "").trim().slice(0, 32);
      profileStore.setProfile({ nickname: v }).then((ok) => {
        if (!ok) {
          wx.showToast({ title: "昵称同步失败，请稍后重试", icon: "none" });
        }
      });
    }, 500);
  },

  onNicknameBlur() {
    if (this._nicknameSyncTimer) {
      clearTimeout(this._nicknameSyncTimer);
      this._nicknameSyncTimer = null;
    }
    const nickname = String(this.data.nickname || "").trim().slice(0, 32);
    this.setData({ nickname });
    profileStore.patchLocalProfile({ nickname });
    profileStore.setProfile({ nickname }).then((ok) => {
      if (!ok) {
        wx.showToast({ title: "昵称同步失败，请稍后重试", icon: "none" });
      }
    });
  },

  onHide() {
    if (this._nicknameSyncTimer) {
      clearTimeout(this._nicknameSyncTimer);
      this._nicknameSyncTimer = null;
      const nickname = String(this.data.nickname || "").trim().slice(0, 32);
      profileStore.patchLocalProfile({ nickname });
      profileStore.setProfile({ nickname });
    }
  },

  onChooseAvatar(e) {
    const url = e.detail.avatarUrl;
    if (typeof url === "string" && url) {
      const oid = rideService.ensureOpenId();
      wx.showLoading({ title: "上传中", mask: true });
      profileStore
        .setAvatarFromTempFile(url, oid)
        .then((r) => {
          if (!r.ok) {
            wx.showToast({ title: "头像上传失败", icon: "none" });
            return;
          }
          this.setData({ avatarUrl: r.avatarUrl || "" });
          wx.showToast({ title: "头像已更新", icon: "success" });
        })
        .catch(() => wx.showToast({ title: "头像上传失败", icon: "none" }))
        .finally(() => wx.hideLoading());
    }
  },

  goMyJoins() {
    wx.navigateTo({ url: "/pages/my-joins/my-joins" });
  },

  goFavorites() {
    wx.navigateTo({ url: "/pages/favorites/favorites" });
  },

  goSettings() {
    wx.navigateTo({ url: "/pages/settings/settings" });
  },

  onEditRide(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/edit-ride/edit-ride?id=${id}` });
  },

  onManageApps(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/ride-manage/ride-manage?id=${id}` });
  },

  /**
   * 次要操作：取消、下架、删除
   */
  onOpenActionSheet(e) {
    const id = e.currentTarget.dataset.id;
    const ride = this.data.rides.find((x) => x.id === id);
    if (!ride) {
      return;
    }
    /** @type {string[]} */
    const items = [];
    /** @type {string[]} */
    const keys = [];
    if (ride.canCancel) {
      items.push("取消行程");
      keys.push("cancel");
    }
    if (ride.canOffline) {
      items.push("下架（首页不展示）");
      keys.push("offline");
    }
    items.push("删除记录");
    keys.push("delete");
    wx.showActionSheet({
      itemList: items,
      success: (res) => {
        const key = keys[res.tapIndex];
        if (key === "cancel") {
          this.setData({
            cancelPanel: { show: true, rideId: id, reason: "" }
          });
        } else if (key === "offline") {
          this.promptOffline(id);
        } else if (key === "delete") {
          this.promptDelete(id);
        }
      }
    });
  },

  promptOffline(id) {
    wx.showModal({
      title: "确认下架",
      content: "下架后该行程将不再出现在首页列表，可在「我的」中查看。",
      confirmText: "下架",
      confirmColor: "#5B8DEF",
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        const ride = (this.data.rides || []).find((x) => String(x.id) === String(id));
        const rideLabel = formatRideLabel(ride || { id });
        rideService
          .setStatus(id, "inactive")
          .then((ok) => {
            if (!ok) {
              wx.showToast({ title: "操作失败", icon: "none" });
              return;
            }
            homeListCache.clear();
            messageCenter.pushMessage({
              title: "已下架行程",
              body: rideLabel
            });
            refreshMessageBadge();
            wx.showToast({ title: "已下架", icon: "success" });
            this.loadMine();
          })
          .catch(() => wx.showToast({ title: "操作失败", icon: "none" }));
      }
    });
  },

  promptDelete(id) {
    wx.showModal({
      title: "确认删除",
      content: "删除后不可恢复，确定要删除这条行程吗？",
      confirmText: "删除",
      confirmColor: "#F5222D",
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        const ride = (this.data.rides || []).find((x) => String(x.id) === String(id));
        const rideLabel = formatRideLabel(ride || { id });
        rideService
          .removeById(id)
          .then((ok) => {
            if (!ok) {
              wx.showToast({ title: "操作失败", icon: "none" });
              return;
            }
            homeListCache.clear();
            messageCenter.pushMessage({
              title: "已删除行程",
              body: rideLabel
            });
            refreshMessageBadge();
            wx.showToast({ title: "已删除", icon: "success" });
            this.loadMine();
          })
          .catch(() => wx.showToast({ title: "操作失败", icon: "none" }));
      }
    });
  },

  goStudentVerify() {
    wx.navigateTo({ url: "/pages/verify/verify" });
  },

  goDriverVerify() {
    wx.navigateTo({ url: "/pages/driver-verify/driver-verify" });
  },

  goMessages() {
    wx.switchTab({ url: "/pages/messages/messages" });
  },

  goPublish() {
    wx.navigateTo({ url: "/pages/publish/publish?direction=leave" });
  },

  onMarkFull(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "标为已满员",
      content: "该行程仍将显示在首页，卡片会置灰提示已满员。",
      confirmText: "确认",
      confirmColor: "#5B8DEF",
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        const ride = (this.data.rides || []).find((x) => String(x.id) === String(id));
        const rideLabel = formatRideLabel(ride || { id });
        rideService
          .setTripStatus(id, "full")
          .then((ok) => {
            if (!ok) {
              wx.showToast({ title: "操作失败", icon: "none" });
              return;
            }
            homeListCache.clear();
            messageCenter.pushMessage({
              title: "已标为已满员",
              body: rideLabel
            });
            refreshMessageBadge();
            wx.showToast({ title: "已更新", icon: "success" });
            this.loadMine();
          })
          .catch(() => wx.showToast({ title: "操作失败", icon: "none" }));
      }
    });
  },

  onReopen(e) {
    const id = e.currentTarget.dataset.id;
    const ride = (this.data.rides || []).find((x) => String(x.id) === String(id));
    const rideLabel = formatRideLabel(ride || { id });
    rideService
      .setTripStatus(id, "open")
      .then((ok) => {
        if (!ok) {
          wx.showToast({ title: "操作失败", icon: "none" });
          return;
        }
        homeListCache.clear();
        messageCenter.pushMessage({
          title: "已恢复招募",
          body: rideLabel
        });
        refreshMessageBadge();
        wx.showToast({ title: "已恢复", icon: "none" });
        this.loadMine();
      })
      .catch(() => wx.showToast({ title: "操作失败", icon: "none" }));
  },

  onComplete(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "标记已完成",
      content: "完成后行程将从首页移除，且不可再标为进行中。",
      confirmText: "完成",
      confirmColor: "#5B8DEF",
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        const ride = (this.data.rides || []).find((x) => String(x.id) === String(id));
        const rideLabel = formatRideLabel(ride || { id });
        rideService
          .setTripStatus(id, "completed")
          .then((ok) => {
            if (!ok) {
              wx.showToast({ title: "操作失败", icon: "none" });
              return;
            }
            homeListCache.clear();
            messageCenter.pushMessage({
              title: "行程已标记完成",
              body: rideLabel
            });
            refreshMessageBadge();
            wx.showToast({ title: "已更新", icon: "success" });
            this.loadMine();
          })
          .catch(() => wx.showToast({ title: "操作失败", icon: "none" }));
      }
    });
  },

  onOpenCancel(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({
      cancelPanel: { show: true, rideId: id, reason: "" }
    });
  },

  onCancelReasonInput(e) {
    this.setData({
      "cancelPanel.reason": e.detail.value
    });
  },

  closeCancelPanel() {
    this.setData({
      cancelPanel: { show: false, rideId: "", reason: "" }
    });
  },

  confirmCancelRide() {
    const { rideId, reason } = this.data.cancelPanel;
    if (!rideId) {
      this.closeCancelPanel();
      return;
    }
    rideService
      .setTripStatus(rideId, "cancelled", { cancelReason: reason })
      .then((ok) => {
        if (!ok) {
          wx.showToast({ title: "操作失败", icon: "none" });
          return;
        }
        homeListCache.clear();
        messageCenter.pushMessage({
          title: "已取消行程",
          body: reason.trim() ? `原因：${reason.trim()}` : "原因：行程取消"
        });
        refreshMessageBadge();
        wx.showToast({ title: "已取消", icon: "none" });
        this.closeCancelPanel();
        this.loadMine();
      })
      .catch(() => wx.showToast({ title: "操作失败", icon: "none" }));
  },

  onDelete(e) {
    const id = e.currentTarget.dataset.id;
    this.promptDelete(id);
  }
});
