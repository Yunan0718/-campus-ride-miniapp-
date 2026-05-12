const rideService = require("../../services/rideService.js");
const bookingStore = require("../../services/booking-store.js");
const prefsStore = require("../../services/prefs-store.js");
const reportStore = require("../../services/report-store.js");
const homeListCache = require("../../utils/home-list-cache.js");
const authStore = require("../../services/auth-store.js");
const ratingStore = require("../../services/rating-store.js");
const { requestApplicantSubscribe } = require("../../utils/subscribe-message.js");
const cloudChat = require("../../services/cloud-chat.js");

const REPORT_TYPES = ["虚假信息", "骚扰辱骂", "其他"];

/**
 * @param {object} ride
 */
function tripMetaFromRide(ride) {
  const ts = ride.trip_status || "open";
  if (ride.status === "inactive") {
    if (ts === "cancelled") {
      return {
        tripLabel: "已取消",
        cancelReason: ride.cancel_reason || "",
        cardDimmed: true
      };
    }
    if (ts === "completed") {
      return {
        tripLabel: "已完成",
        cancelReason: "",
        cardDimmed: true
      };
    }
    return {
      tripLabel: "已下架",
      cancelReason: "",
      cardDimmed: true
    };
  }
  if (ts === "full") {
    return {
      tripLabel: "已满员",
      cancelReason: "",
      cardDimmed: true
    };
  }
  return {
    tripLabel: "进行中",
    cancelReason: "",
    cardDimmed: false
  };
}

/**
 * @param {object} ride
 */
function seatHintFromRide(ride) {
  const ts = ride.trip_status || "open";
  if (ride.status !== "active" || ts !== "full") {
    return "";
  }
  if (ride.role === "driver") {
    return "已满员：余座已为 0；可与司机沟通是否可加座。卡片仍展示，方便已联系乘客核对。";
  }
  return "已满员：信息仍展示便于核对；若希望同行，请先与对方确认是否仍有空位。";
}

/**
 * @param {string} role
 */
function applyTextByRole(role) {
  return role === "passenger" ? "邀请同行" : "申请拼车";
}

Page({
  data: {
    rideId: "",
    ride: null,
    tripLabel: "",
    cancelReason: "",
    cardDimmed: false,
    seatHint: "",
    isOwner: false,
    isFavorite: false,
    canApply: false,
    hasOngoingApplication: false,
    myApplicationStatus: "",
    myApplicationStatusText: "",
    actionStatusText: "",
    applyBtnText: "申请拼车",
    showFavoriteAction: false,
    showApplyAction: false,
    showContactAction: true,
    showMyJoinAction: false,
    showReportAction: false,
    showBlockAction: false,
    showManageAction: false,
    hasFromLoc: false,
    hasPickupLoc: false,
    hasToLoc: false,
    applyOpen: false,
    applySubmitting: false,
    applySeats: 1,
    applyNote: "",
    reportOpen: false,
    reportType: "其他",
    reportDetail: "",
    reportTypeOptions: REPORT_TYPES,
    vehiclePhotoDisplayUrl: "",
    vehicleInfoLine: "",
    publisherRatingText: ""
  },

  onLoad(options) {
    if (typeof wx.showShareMenu === "function") {
      wx.showShareMenu({
        menus: ["shareAppMessage"]
      });
    }
    rideService.init();
    if (!options.id) {
      wx.showToast({ title: "缺少参数", icon: "none" });
      return;
    }
    this.setData({ rideId: String(options.id) });
    this._skipNextShowReload = true;
    this.loadRide({ silent: false });
  },

  onShow() {
    if (this._skipNextShowReload) {
      this._skipNextShowReload = false;
      return;
    }
    if (this.data.rideId) {
      this.loadRide({ silent: true });
    }
  },

  onPullDownRefresh() {
    this.refreshRide({ silent: true }).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  onManualRefresh() {
    this.refreshRide({ silent: false });
  },

  refreshRide(opts) {
    const silent = Boolean(opts && opts.silent);
    if (!this.data.rideId) {
      return Promise.resolve();
    }
    if (this._refreshPromise) {
      return this._refreshPromise;
    }
    this._refreshPromise = Promise.resolve()
      .then(() => this.loadRide({ silent: true }))
      .then(() => {
        if (this._lastLoadFailed) {
          if (!silent) {
            wx.showToast({ title: "刷新失败，请稍后重试", icon: "none" });
          }
          return;
        }
        if (!silent) {
          wx.showToast({ title: "已刷新", icon: "none" });
        }
      })
      .catch(() => {
        if (!silent) {
          wx.showToast({ title: "刷新失败，请稍后重试", icon: "none" });
        }
      })
      .finally(() => {
        this._refreshPromise = null;
      });
    return this._refreshPromise;
  },

  loadRide(opts) {
    const silent = Boolean(opts && opts.silent);
    const id = this.data.rideId;
    if (!id) {
      return Promise.resolve();
    }
    const token = Date.now();
    this._loadToken = token;
    const my = rideService.ensureOpenId();
    return Promise.all([rideService.getById(id), bookingStore.listForApplicant(my)])
      .then((result) => {
        this._lastLoadFailed = false;
        if (this._loadToken !== token) {
          return;
        }
        const pair = Array.isArray(result) ? result : [];
        const ride = pair[0] || null;
        const apps = Array.isArray(pair[1]) ? pair[1] : [];
        if (!ride) {
          wx.showToast({ title: "行程不存在", icon: "none" });
          return;
        }
        const roleText = ride.role === "driver" ? "车找人" : "人找车";
        const seatsMeta = ride.role === "driver" ? "余座" : "人数";
        const meta = tripMetaFromRide(ride);
        const seatHint = seatHintFromRide(ride);
        const isOwner = String(ride.openid) === String(my);
        const myRideApps = apps
          .filter((app) => String(app && app.ride_id) === String(ride.id))
          .sort((a, b) => Number(b && b.created_at) - Number(a && a.created_at));
        const latestMyApp = myRideApps[0] || null;
        const myApplicationStatus = latestMyApp ? String(latestMyApp.status || "") : "";
        let myApplicationStatusText = "";
        if (myApplicationStatus === "pending") {
          myApplicationStatusText = "你的申请状态：待处理";
        } else if (myApplicationStatus === "accepted") {
          myApplicationStatusText = "你的申请状态：已通过";
        } else if (myApplicationStatus === "boarded") {
          myApplicationStatusText = "你的申请状态：已确认上车";
        } else if (myApplicationStatus === "rejected") {
          myApplicationStatusText = "你的申请状态：未通过";
        } else if (myApplicationStatus === "cancelled_by_applicant") {
          myApplicationStatusText = "你的申请状态：已撤销";
        }
        const hasOngoingApplication = apps.some(
          (app) =>
            String(app && app.ride_id) === String(ride.id) &&
            (String(app && app.status) === "pending" ||
              String(app && app.status) === "accepted" ||
              String(app && app.status) === "boarded")
        );
        const ts = ride.trip_status || "open";
        const canReapply =
          myApplicationStatus === "rejected" || myApplicationStatus === "cancelled_by_applicant";
        const canApply = !isOwner && ride.status === "active" && ts === "open" && !hasOngoingApplication;
        const applyBtnText = canReapply ? `重新${applyTextByRole(ride.role)}` : applyTextByRole(ride.role);
        const showFavoriteAction = !isOwner;
        const showApplyAction = canApply;
        const showContactAction = !isOwner;
        const showMyJoinAction = !isOwner && Boolean(myApplicationStatus);
        const showReportAction = !isOwner;
        const showBlockAction = !isOwner;
        const showManageAction = isOwner && ride.role === "driver" && ride.status === "active";
        let actionStatusText = "";
        if (isOwner) {
          if (ts === "full") {
            actionStatusText = "当前行程已满员，可前往处理申请。";
          } else if (ts === "cancelled") {
            actionStatusText = "当前行程已取消。";
          } else if (ts === "completed") {
            actionStatusText = "当前行程已完成。";
          } else {
            actionStatusText = "你是该行程发布者。";
          }
        } else if (myApplicationStatus === "pending") {
          actionStatusText = "你的申请：待处理";
        } else if (myApplicationStatus === "accepted") {
          actionStatusText = "你的申请：已通过";
        } else if (myApplicationStatus === "boarded") {
          actionStatusText = "你的申请：已确认上车";
        } else if (myApplicationStatus === "rejected") {
          actionStatusText = "你的申请：未通过";
        } else if (myApplicationStatus === "cancelled_by_applicant") {
          actionStatusText = "你的申请：已撤销";
        } else if (ts === "full") {
          actionStatusText = "该行程已满员";
        } else if (ts === "cancelled") {
          actionStatusText = "该行程已取消";
        } else if (ts === "completed") {
          actionStatusText = "该行程已完成";
        }
        const hasFromLoc =
          Number.isFinite(Number(ride.from_lat)) && Number.isFinite(Number(ride.from_lng));
        const hasPickupLoc =
          Number.isFinite(Number(ride.pickup_lat)) && Number.isFinite(Number(ride.pickup_lng));
        const hasToLoc = Number.isFinite(Number(ride.to_lat)) && Number.isFinite(Number(ride.to_lng));
        const priceNote =
          typeof ride.price_note === "string" && ride.price_note.trim() ? ride.price_note : "";
        let roleExtraLine = "";
        const vehicleInfoRaw =
          ride.role === "driver" ? String(ride.vehicle_info_text || "").trim() : "";
        const vehicleInfoLine = vehicleInfoRaw ? `车辆信息：${vehicleInfoRaw}` : "";
        if (ride.role === "driver") {
          const parts = [];
          if (String(ride.car_plate || "").trim()) {
            parts.push(`车牌号：${String(ride.car_plate).trim()}`);
          }
          if (String(ride.car_model || "").trim()) {
            parts.push(`车型：${String(ride.car_model).trim()}`);
          }
          roleExtraLine = parts.join("  ");
        } else {
          const parts = [];
          if (String(ride.luggage_note || "").trim()) {
            parts.push(`行李：${String(ride.luggage_note).trim()}`);
          }
          if (String(ride.expected_price || "").trim()) {
            parts.push(`期望价格：${String(ride.expected_price).trim()}`);
          }
          roleExtraLine = parts.join("  ");
        }
        this.setData({
          ride: {
            ...ride,
            roleText,
            seatsMeta,
            priceNoteLine: priceNote,
            roleExtraLine
          },
          tripLabel: meta.tripLabel,
          cancelReason: meta.cancelReason,
          cardDimmed: meta.cardDimmed,
          seatHint,
          isOwner,
          isFavorite: prefsStore.isFavorite(ride.id),
          canApply,
          hasOngoingApplication,
          myApplicationStatus,
          myApplicationStatusText,
          actionStatusText,
          applyBtnText,
          showFavoriteAction,
          showApplyAction,
          showContactAction,
          showMyJoinAction,
          showReportAction,
          showBlockAction,
          showManageAction,
          hasFromLoc,
          hasPickupLoc,
          hasToLoc,
          vehiclePhotoDisplayUrl: "",
          vehicleInfoLine,
          publisherRatingText: ""
        });
        const pubOid = String(ride.openid || "").trim();
        if (pubOid) {
          ratingStore
            .statsForUser(pubOid)
            .then((s) => {
              const stats = s && typeof s === "object" ? s : { count: 0, avg: 0, goodRate: 0 };
              const txt =
                Number(stats.count || 0) > 0
                  ? `信用评分：${Number(stats.avg || 0).toFixed(1)}（${Number(stats.goodRate || 0)}%好评，${Number(stats.count || 0)}条）`
                  : "信用评分：暂无";
              this.setData({ publisherRatingText: txt });
            })
            .catch(() => {});
        }
        const vfid = String(ride.vehicle_photo_file_id || "").trim();
        if (ride.role === "driver" && vfid.startsWith("cloud://") && wx.cloud && typeof wx.cloud.getTempFileURL === "function") {
          wx.cloud
            .getTempFileURL({ fileList: [vfid] })
            .then((res) => {
              const list = res && Array.isArray(res.fileList) ? res.fileList : [];
              const u = list[0] && list[0].tempFileURL ? String(list[0].tempFileURL) : "";
              if (u) {
                this.setData({ vehiclePhotoDisplayUrl: u });
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        this._lastLoadFailed = true;
        if (!silent) {
          wx.showToast({ title: "加载失败，请稍后重试", icon: "none" });
        }
      });
  },

  previewVehiclePhoto() {
    const u = String(this.data.vehiclePhotoDisplayUrl || "").trim();
    if (!u) {
      return;
    }
    wx.previewImage({ urls: [u], current: u });
  },

  onShareAppMessage() {
    const ride = this.data.ride;
    if (!ride) {
      return { title: "校园顺风车", path: "/pages/index/index" };
    }
    return {
      title: `[${ride.roleText}] ${ride.from} → ${ride.to}`,
      path: `/pages/detail/detail?id=${ride.id}`
    };
  },

  noop() {},

  ensureActionLogin(reason) {
    return authStore.ensureLogin({
      reason: reason || "该功能需要先登录",
      redirectUrl: this.data.rideId
        ? `/pages/detail/detail?id=${encodeURIComponent(String(this.data.rideId))}`
        : "/pages/index/index"
    });
  },

  onContact() {
    if (!this.ensureActionLogin("联系对方需要先登录")) {
      return;
    }
    this.goChat();
  },

  toggleFavorite() {
    if (!this.ensureActionLogin("收藏行程需要先登录")) {
      return;
    }
    const ride = this.data.ride;
    if (!ride) {
      return;
    }
    const on = prefsStore.toggleFavorite(ride.id);
    homeListCache.clear();
    this.setData({ isFavorite: on });
    wx.showToast({ title: on ? "已收藏" : "已取消收藏", icon: "none" });
  },

  openMapByTarget(target) {
    const ride = this.data.ride;
    if (!ride) {
      return;
    }
    let lat = null;
    let lng = null;
    let name = "";
    let addr = "";
    if (target === "pickup") {
      lat = ride.pickup_lat;
      lng = ride.pickup_lng;
      name = ride.pickup_point || "上车点";
      addr = ride.pickup_point || "";
    } else if (target === "to") {
      lat = ride.to_lat;
      lng = ride.to_lng;
      name = ride.to || "目的地";
      addr = ride.to || "";
    } else {
      lat = ride.from_lat;
      lng = ride.from_lng;
      name = ride.from || "出发位置";
      addr = ride.pickup_point || ride.from || "";
    }
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      wx.showToast({ title: "暂无坐标", icon: "none" });
      return;
    }
    wx.openLocation({
      latitude: Number(lat),
      longitude: Number(lng),
      name,
      address: addr,
      fail: () => wx.showToast({ title: "无法打开地图", icon: "none" })
    });
  },

  openFromMap() {
    this.openMapByTarget("from");
  },

  openPickupMap() {
    this.openMapByTarget("pickup");
  },

  openToMap() {
    this.openMapByTarget("to");
  },

  goChat() {
    const id = this.data.rideId;
    const ride = this.data.ride;
    if (!ride) {
      return;
    }
    const my = rideService.ensureOpenId();
    const other = String(ride.openid || "");
    if (!other || String(other) === String(my)) {
      wx.switchTab({ url: "/pages/messages/messages" });
      return;
    }
    cloudChat
      .ensureConversation({ rideId: id, toOpenid: other })
      .then((r) => {
        if (!r || r.ok !== true) {
          wx.showToast({ title: (r && r.message) || "无法创建会话", icon: "none" });
          return;
        }
        wx.navigateTo({
          url: `/pages/ride-chat/ride-chat?rideId=${encodeURIComponent(id)}&peer=${encodeURIComponent(other)}`
        });
      })
      .catch(() => wx.showToast({ title: "无法创建会话", icon: "none" }));
  },

  goEdit() {
    const id = this.data.rideId;
    wx.navigateTo({ url: `/pages/edit-ride/edit-ride?id=${id}` });
  },

  goManage() {
    const id = this.data.rideId;
    wx.navigateTo({ url: `/pages/ride-manage/ride-manage?id=${id}` });
  },

  goMyJoins() {
    wx.navigateTo({ url: "/pages/my-joins/my-joins" });
  },

  openApply() {
    if (!this.ensureActionLogin("申请拼车需要先登录")) {
      return;
    }
    if (this.data.hasOngoingApplication) {
      wx.showModal({
        title: "已申请过",
        content: "该行程已有进行中的申请，可到「我的-我参与的」查看进度。",
        confirmText: "去查看",
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: "/pages/my-joins/my-joins" });
          }
        }
      });
      return;
    }
    requestApplicantSubscribe().then(() => {
      this.setData({ applyOpen: true, applySeats: 1, applyNote: "" });
    });
  },

  closeApply() {
    if (this.data.applySubmitting) {
      return;
    }
    this.setData({ applyOpen: false });
  },

  onApplySeatsInput(e) {
    const raw = e.detail.value;
    const n = raw === "" ? 1 : Math.floor(Number(raw));
    const applySeats = Math.max(1, Math.min(6, Number.isFinite(n) && n > 0 ? n : 1));
    this.setData({ applySeats });
  },

  onApplyNote(e) {
    this.setData({ applyNote: e.detail.value });
  },

  submitApply() {
    const ride = this.data.ride;
    if (!ride) {
      return;
    }
    if (this.data.applySubmitting) {
      return;
    }
    const applicantOpenid = rideService.ensureOpenId();
    const { applySeats, applyNote } = this.data;
    this.setData({ applySubmitting: true });
    bookingStore
      .submitApplication({
        rideId: ride.id,
        publisherOpenid: String(ride.openid),
        applicantOpenid,
        seats: applySeats,
        note: applyNote
      })
      .then((r) => {
        if (!r.ok) {
          wx.showToast({ title: r.message, icon: "none" });
          return;
        }
        this.setData({ applyOpen: false, applySubmitting: false });
        wx.showToast({ title: "申请已提交", icon: "success" });
        this.loadRide({ silent: true });
      })
      .catch(() => wx.showToast({ title: "申请失败", icon: "none" }))
      .finally(() => {
        if (this.data.applySubmitting) {
          this.setData({ applySubmitting: false });
        }
      });
  },

  openReportPanel() {
    if (!this.ensureActionLogin("举报功能需要先登录")) {
      return;
    }
    this.setData({ reportOpen: true, reportType: "其他", reportDetail: "" });
  },

  closeReport() {
    this.setData({ reportOpen: false });
  },

  onReportTypeChange(e) {
    const i = Number(e.detail.value);
    const type = REPORT_TYPES[Number.isFinite(i) ? i : 0] || "其他";
    this.setData({ reportType: type });
  },

  onReportDetailInput(e) {
    this.setData({ reportDetail: e.detail.value });
  },

  submitReport() {
    const ride = this.data.ride;
    if (!ride) {
      return;
    }
    const reporterOpenid = rideService.ensureOpenId();
    const { reportType, reportDetail } = this.data;
    const detailText = String(reportDetail || "").trim();
    if (detailText.length < 5) {
      wx.showToast({ title: "请至少填写 5 个字说明", icon: "none" });
      return;
    }
    reportStore
      .addReport({
        rideId: ride.id,
        targetOpenid: String(ride.openid),
        reporterOpenid,
        type: reportType,
        detail: detailText
      })
      .then((r) => {
        if (!r.ok) {
          wx.showToast({ title: r.message || "提交失败", icon: "none" });
          return;
        }
        this.setData({ reportOpen: false });
        wx.showToast({ title: "已记录，感谢反馈", icon: "none" });
      })
      .catch(() => wx.showToast({ title: "提交失败", icon: "none" }));
  },

  onBlockPublisher() {
    if (!this.ensureActionLogin("拉黑发布者需要先登录")) {
      return;
    }
    const ride = this.data.ride;
    if (!ride || this.data.isOwner) {
      return;
    }
    wx.showModal({
      title: "拉黑发布者",
      content: "拉黑后首页将隐藏对方发布的行程，可在设置中解除。",
      confirmColor: "#F5222D",
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        const target = String(ride.openid || "").trim();
        prefsStore.addBlacklist(target);
        if (target && wx.cloud && typeof wx.cloud.callFunction === "function") {
          wx.cloud
            .callFunction({
              name: "blockSubmit",
              data: { blockedOpenid: target }
            })
            .catch(() => {});
        }
        homeListCache.clear();
        wx.showToast({ title: "已拉黑", icon: "none" });
        setTimeout(() => wx.navigateBack(), 400);
      }
    });
  }
});
