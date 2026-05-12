const rideService = require("../../services/rideService.js");
const ratingStore = require("../../services/rating-store.js");

Page({
  data: {
    rideId: "",
    toOpenid: "",
    stars: 5,
    comment: ""
  },

  onLoad(query) {
    rideService.init();
    const rideId = String(query.rideId || "");
    const toOpenid = String(query.toOpenid || "");
    if (!rideId || !toOpenid) {
      wx.showToast({ title: "参数错误", icon: "none" });
      setTimeout(() => wx.navigateBack(), 400);
      return;
    }
    rideService
      .getById(rideId)
      .then((ride) => {
        if (!ride) {
          wx.showToast({ title: "行程不存在", icon: "none" });
          setTimeout(() => wx.navigateBack(), 400);
          return;
        }
        this.setData({ rideId, toOpenid });
      })
      .catch(() => {
        wx.showToast({ title: "加载失败", icon: "none" });
        setTimeout(() => wx.navigateBack(), 400);
      });
  },

  onStarsChange(e) {
    const v = Number(e.detail.value);
    this.setData({ stars: Number.isFinite(v) ? v : 5 });
  },

  onComment(e) {
    this.setData({ comment: e.detail.value });
  },

  onSubmit() {
    const { rideId, toOpenid, stars, comment } = this.data;
    const from = rideService.ensureOpenId();
    ratingStore
      .addRating({
        fromOpenid: from,
        toOpenid,
        rideId,
        stars,
        comment
      })
      .then((r) => {
        if (!r.ok) {
          wx.showToast({ title: r.message, icon: "none" });
          return;
        }
        wx.showToast({ title: "感谢评价", icon: "success" });
        setTimeout(() => wx.navigateBack(), 400);
      })
      .catch(() => wx.showToast({ title: "提交失败", icon: "none" }));
  }
});
