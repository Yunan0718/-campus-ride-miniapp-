const rideService = require("../../services/rideService.js");
const prefsStore = require("../../services/prefs-store.js");

Page({
  data: {
    items: []
  },

  onShow() {
    rideService.init();
    prefsStore.syncFavoritesFromCloud().then(() => {
      const ids = prefsStore.getFavoriteIds();
      Promise.all(
        ids.map((id) =>
          rideService
            .getById(id)
            .then((r) => r)
            .catch(() => null)
        )
      ).then((rows) => {
        const items = (rows || [])
          .filter((r) => r)
          .map((r) => {
            let statusText = "";
            const ts = r.trip_status || "open";
            if (r.status !== "active") {
              if (ts === "cancelled") statusText = "已取消";
              else if (ts === "completed") statusText = "已完成";
              else statusText = "已下架";
            } else if (ts === "full") {
              statusText = "已满员";
            }
            return {
              id: r.id,
              rideNo: String(r.ride_no || ""),
              roleText: r.role === "driver" ? "车找人" : "人找车",
              routeLine: `${r.from} → ${r.to}`,
              departAt: r.depart_at,
              statusText,
              dimmed: r.status !== "active" || ts === "full"
            };
          });
        this.setData({ items });
      });
    });
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/detail/detail?id=${id}` });
  }
});
