const analyticsLocal = require("../../services/analytics-local.js");

const KEY = "campus_agreement_v1_accepted";

Page({
  data: {
    fromSettings: false,
    alreadyAccepted: false
  },

  onLoad(query) {
    let accepted = false;
    try {
      accepted = Boolean(wx.getStorageSync(KEY));
    } catch {
      accepted = false;
    }
    this.setData({
      fromSettings: query.from === "settings",
      alreadyAccepted: accepted
    });
  },

  onShow() {
    if (this.data.fromSettings) {
      return;
    }
    try {
      if (wx.getStorageSync(KEY)) {
        wx.switchTab({
          url: "/pages/index/index",
          fail: () => {}
        });
      }
    } catch {
      // ignore
    }
  },

  onAccept() {
    wx.setStorageSync(KEY, true);
    analyticsLocal.track("agreement_accept");
    wx.switchTab({
      url: "/pages/index/index",
      fail: () => wx.reLaunch({ url: "/pages/index/index" })
    });
  },

  onBackFromSettings() {
    wx.navigateBack({
      fail: () => {
        wx.switchTab({ url: "/pages/index/index" });
      }
    });
  }
});
