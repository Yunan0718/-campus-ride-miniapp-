const rideService = require("../../services/rideService.js");
const bookingStore = require("../../services/booking-store.js");

/**
 * @param {{ status: string }} app
 */
function statusMeta(app) {
  if (app.status === "pending") {
    return { text: "待处理", cls: "badge--pending" };
  }
  if (app.status === "accepted") {
    return { text: "已通过", cls: "badge--ok" };
  }
  if (app.status === "boarded") {
    return { text: "已确认上车", cls: "badge--ok" };
  }
  if (app.status === "rejected") {
    return { text: "未通过", cls: "badge--bad" };
  }
  return { text: "已撤销", cls: "badge--bad" };
}

Page({
  data: {
    items: [],
    loading: false,
    loaded: false,
    focusRideId: "",
    focusCardId: ""
  },

  onLoad(options) {
    const focusRideId = options && options.focusRideId ? String(options.focusRideId) : "";
    this.setData({ focusRideId });
  },

  onShow() {
    this.reload();
  },

  reload() {
    rideService.init();
    const oid = rideService.ensureOpenId();
    const token = Date.now() + Math.random();
    this._reloadToken = token;
    this.setData({ loading: true });
    bookingStore
      .listForApplicant(oid)
      .then((apps) => {
        const rows = Array.isArray(apps) ? apps : [];
        rows.sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));
        return Promise.all(
          rows.map((app) =>
            rideService
              .getById(app.ride_id)
              .then((ride) => ({ app, ride }))
              .catch(() => ({ app, ride: null }))
          )
        );
      })
      .then((pairs) => {
        if (this._reloadToken !== token) {
          return;
        }
        const items = (pairs || []).map(({ app, ride }) => {
          const meta = statusMeta(app);
          const routeLine = ride ? `${ride.from} → ${ride.to}` : "（行程已删除或下架）";
          const departAt = ride ? ride.depart_at : "";
          const publisherOpenid = ride ? String(ride.openid) : String(app.publisher_openid);
          return {
            appId: app.id,
            rideId: app.ride_id,
            rideNo: ride ? String(ride.ride_no || "") : "",
            routeLine,
            departAt,
            statusText: meta.text,
            statusClass: meta.cls,
            publisherOpenid,
            canCancel: app.status === "pending",
            canEdit: app.status === "pending",
            canGoDetail: Boolean(ride),
            canRate: (app.status === "accepted" || app.status === "boarded") && Boolean(ride),
            seats: Math.max(1, Math.floor(Number(app.seats) || 1)),
            note: String(app.note || "")
          };
        });
        const focusRideId = String(this.data.focusRideId || "");
        const focused = focusRideId ? items.find((x) => String(x.rideId) === focusRideId) : null;
        this.setData({ items, focusCardId: focused ? `join_${focused.appId}` : "", loading: false, loaded: true });
      })
      .catch(() => {
        if (this._reloadToken !== token) {
          return;
        }
        this.setData({ items: [], loading: false, loaded: true });
      });
  },

  onCancel(e) {
    const id = e.currentTarget.dataset.id;
    bookingStore.cancelByApplicant(id).then((r) => {
      if (!r.ok) {
        wx.showToast({ title: r.message || "无法撤销", icon: "none" });
        return;
      }
      wx.showToast({ title: "已撤销", icon: "none" });
      this.reload();
    });
  },

  onEditApplication(e) {
    const id = String(e.currentTarget.dataset.id || "");
    const curSeats = Math.max(1, Math.floor(Number(e.currentTarget.dataset.seats) || 1));
    const curNote = String(e.currentTarget.dataset.note || "");
    wx.showModal({
      title: "修改申请人数",
      editable: true,
      placeholderText: "1-6",
      content: String(curSeats),
      success: (res) => {
        if (!res.confirm) return;
        const nextSeats = Math.max(1, Math.min(6, Math.floor(Number(res.content) || curSeats)));
        wx.showModal({
          title: "修改备注（选填）",
          editable: true,
          placeholderText: "输入备注",
          content: curNote,
          success: (res2) => {
            if (!res2.confirm) return;
            bookingStore.updateByApplicant(id, nextSeats, String(res2.content || "")).then((r) => {
              if (!r.ok) {
                wx.showToast({ title: r.message || "修改失败", icon: "none" });
                return;
              }
              wx.showToast({ title: "已修改", icon: "none" });
              this.reload();
            });
          }
        });
      }
    });
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/detail/detail?id=${id}` });
  },

  goRate(e) {
    const rideId = e.currentTarget.dataset.ride;
    const target = e.currentTarget.dataset.target;
    wx.navigateTo({
      url: `/pages/rate/rate?rideId=${encodeURIComponent(rideId)}&toOpenid=${encodeURIComponent(target)}`
    });
  }
});
