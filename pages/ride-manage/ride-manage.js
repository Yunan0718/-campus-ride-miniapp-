const rideService = require("../../services/rideService.js");
const bookingStore = require("../../services/booking-store.js");
const homeListCache = require("../../utils/home-list-cache.js");
const { requestPublisherSubscribe } = require("../../utils/subscribe-message.js");
const cloudChat = require("../../services/cloud-chat.js");

/**
 * @param {number} t
 */
function formatTime(t) {
  const d = new Date(t);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * @param {string} oid
 */
function userLabel(oid) {
  const s = String(oid || "");
  return s ? `申请者 ${s.slice(-6)}` : "申请者";
}

Page({
  data: {
    rideId: "",
    ride: null,
    pendingList: [],
    acceptedList: [],
    boardedList: []
  },

  onLoad(options) {
    rideService.init();
    const id = options.id ? String(options.id) : "";
    if (!id) {
      wx.showToast({ title: "缺少参数", icon: "none" });
      return;
    }
    this.setData({ rideId: id });
    this._skipNextShowReload = true;
    this.reload({ silent: false });
  },

  onShow() {
    if (this._skipNextShowReload) {
      this._skipNextShowReload = false;
      return;
    }
    if (!this.data.rideId) {
      return;
    }
    if (!this._publisherSubscribeAsked) {
      this._publisherSubscribeAsked = true;
      requestPublisherSubscribe().finally(() => {
        this.reload({ silent: true });
      });
      return;
    }
    this.reload({ silent: true });
  },

  reload(opts) {
    const silent = Boolean(opts && opts.silent);
    const { rideId } = this.data;
    const oid = rideService.ensureOpenId();
    const token = Date.now();
    this._reloadToken = token;
    Promise.all([rideService.getById(rideId), bookingStore.listForRide(rideId)])
      .then((pair) => {
        const ride = Array.isArray(pair) ? pair[0] : null;
        const apps = Array.isArray(pair) ? pair[1] : [];
        if (this._reloadToken !== token) {
          return;
        }
        if (!ride || String(ride.openid) !== String(oid)) {
          wx.showToast({ title: "无权限", icon: "none" });
          setTimeout(() => wx.navigateBack(), 400);
          return;
        }
        const toRow = (x) => ({
          id: x.id,
          seats: x.seats,
          note: x.note || "",
          createdText: formatTime(x.created_at),
          applicantOpenid: String(x.applicant_openid || ""),
          applicantLabel: String(x.applicant_nickname || "").trim() || userLabel(x.applicant_openid)
        });
        const pendingList = (apps || []).filter((x) => x.status === "pending").map((x) => toRow(x));
        const acceptedList = (apps || []).filter((x) => x.status === "accepted").map((x) => toRow(x));
        const boardedList = (apps || []).filter((x) => x.status === "boarded").map((x) => toRow(x));
        this.setData({
          ride: {
            ride_no: String(ride.ride_no || ""),
            from: ride.from,
            to: ride.to,
            depart_at: ride.depart_at,
            seats_left: ride.seats_left,
            role: ride.role
          },
          pendingList,
          acceptedList,
          boardedList
        });
      })
      .catch(() => {
        if (!silent) {
          wx.showToast({ title: "加载失败", icon: "none" });
        }
      });
  },

  onReject(e) {
    const appId = e.currentTarget.dataset.id;
    const oid = rideService.ensureOpenId();
    bookingStore
      .setApplicationStatus(appId, oid, "rejected", { rideId: this.data.rideId })
      .then((r) => {
        if (!r.ok) {
          wx.showToast({ title: r.message, icon: "none" });
          return;
        }
        wx.showToast({ title: "已拒绝", icon: "none" });
        this.reload({ silent: true });
      })
      .catch(() => wx.showToast({ title: "操作失败", icon: "none" }));
  },

  onAccept(e) {
    const appId = e.currentTarget.dataset.id;
    const seats = Number(e.currentTarget.dataset.seats) || 1;
    const { rideId } = this.data;
    const oid = rideService.ensureOpenId();
    rideService
      .getById(rideId)
      .then((ride) => {
        if (!ride) return null;
        const left = Math.max(0, Math.floor(Number(ride.seats_left) || 0));
        if (seats > left) {
          wx.showToast({ title: "余座不足", icon: "none" });
          return null;
        }
        return ride;
      })
      .then((rideOk) => {
        if (!rideOk) return null;
        return bookingStore.setApplicationStatus(appId, oid, "accepted", { rideId });
      })
      .then((r) => {
        if (!r) return;
        if (!r.ok) {
          wx.showToast({ title: r.message, icon: "none" });
          return;
        }
        homeListCache.clear();
        wx.showToast({ title: "已通过", icon: "success" });
        this.reload({ silent: true });
      })
      .catch(() => wx.showToast({ title: "操作失败", icon: "none" }));
  },

  onChatApplicant(e) {
    const peer = String(e.currentTarget.dataset.peer || "");
    const rideId = this.data.rideId;
    if (!peer || !rideId) {
      wx.showToast({ title: "缺少参数", icon: "none" });
      return;
    }
    cloudChat
      .ensureConversation({ rideId, toOpenid: peer })
      .then((r) => {
        if (!r || r.ok !== true) {
          wx.showToast({ title: (r && r.message) || "无法创建会话", icon: "none" });
          return;
        }
        wx.navigateTo({
          url: `/pages/ride-chat/ride-chat?rideId=${encodeURIComponent(rideId)}&peer=${encodeURIComponent(peer)}`
        });
      })
      .catch(() => wx.showToast({ title: "无法创建会话", icon: "none" }));
  },

  onConfirmBoarded(e) {
    const appId = e.currentTarget.dataset.id;
    const oid = rideService.ensureOpenId();
    bookingStore
      .setApplicationStatus(appId, oid, "boarded", { rideId: this.data.rideId })
      .then((r) => {
        if (!r.ok) {
          wx.showToast({ title: r.message, icon: "none" });
          return;
        }
        wx.showToast({ title: "已确认上车", icon: "success" });
        this.reload({ silent: true });
      })
      .catch(() => wx.showToast({ title: "操作失败", icon: "none" }));
  }
});
