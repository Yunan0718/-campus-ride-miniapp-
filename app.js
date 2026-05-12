const rideService = require("./services/rideService.js");
const analyticsLocal = require("./services/analytics-local.js");
const { CLOUD_ENV_ID } = require("./utils/config.js");

App({
  onLaunch() {
    if (wx.cloud) {
      wx.cloud.init({
        env: CLOUD_ENV_ID,
        traceUser: true
      });
    }
    rideService.init();
    analyticsLocal.track("app_launch");
  }
});
