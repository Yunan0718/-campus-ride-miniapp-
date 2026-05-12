const rideService = require("../../services/rideService.js");
const LAST_REAL_LOC_KEY = "campus_last_real_location_v1";

function safeParseFilters(text) {
  const raw = String(text || "").trim();
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(decodeURIComponent(raw));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

Page({
  data: {
    direction: "leave",
    latitude: 39.9042,
    longitude: 116.4074,
    scale: 12,
    markers: [],
    hasUserLocated: false,
    listFilters: {}
  },

  onLoad(query) {
    rideService.init();
    const direction = query.direction === "return" ? "return" : "leave";
    const cachedLoc = wx.getStorageSync(LAST_REAL_LOC_KEY);
    const initPatch = {
      direction,
      listFilters: safeParseFilters(query && query.filters)
    };
    if (
      cachedLoc &&
      Number.isFinite(Number(cachedLoc.latitude)) &&
      Number.isFinite(Number(cachedLoc.longitude))
    ) {
      initPatch.latitude = Number(cachedLoc.latitude);
      initPatch.longitude = Number(cachedLoc.longitude);
    }
    this.setData(initPatch, () => {
      // 首次进入先尝试静默定位，避免初始落在默认坐标
      this.tryLocateCurrent(false);
      this.reloadMarkers();
    });
  },

  onShow() {
    this.reloadMarkers();
  },

  onDirectionTap(e) {
    const direction = e.currentTarget.dataset.dir === "return" ? "return" : "leave";
    if (direction === this.data.direction) {
      return;
    }
    this.setData({ direction }, () => this.reloadMarkers());
  },

  onLocateMe() {
    this.ensureLocationPermissionAndLocate();
  },

  onLocateDebug() {
    wx.getSetting({
      success: (res) => {
        const auth = res && res.authSetting ? res.authSetting : {};
        const v = auth["scope.userFuzzyLocation"];
        const authText =
          v === true ? "已授权(true)" : v === false ? "已拒绝(false)" : "未请求(undefined)";
        wx.getFuzzyLocation({
          type: "gcj02",
          success: (loc) => {
            const accuracy =
              Number.isFinite(Number(loc.accuracy)) && Number(loc.accuracy) > 0
                ? `\naccuracy: ${Math.round(Number(loc.accuracy))}m`
                : "";
            wx.showModal({
              title: "定位诊断",
              showCancel: false,
              content: `授权状态: ${authText}\n定位结果: 成功\nlat: ${Number(loc.latitude).toFixed(
                6
              )}\nlng: ${Number(loc.longitude).toFixed(6)}${accuracy}`
            });
          },
          fail: (err) => {
            const msg = err && err.errMsg ? String(err.errMsg) : "未知错误";
            wx.showModal({
              title: "定位诊断",
              showCancel: false,
              content: `授权状态: ${authText}\n定位结果: 失败\nerrMsg: ${msg}`
            });
          }
        });
      },
      fail: () => {
        wx.showModal({
          title: "定位诊断",
          showCancel: false,
          content: "读取授权状态失败，请重试。"
        });
      }
    });
  },

  ensureLocationPermissionAndLocate() {
    wx.getSetting({
      success: (res) => {
        const auth = res && res.authSetting ? res.authSetting : {};
        const v = auth["scope.userFuzzyLocation"];
        if (v === true) {
          this.tryLocateCurrent(true);
          return;
        }
        if (v === false) {
          wx.showModal({
            title: "需要定位权限",
            content: "请在「设置」中开启模糊定位权限，用于在地图上显示你的当前位置。",
            confirmText: "去设置",
            success: (m) => {
              if (!m.confirm) return;
              wx.openSetting({
                success: (st) => {
                  if (st && st.authSetting && st.authSetting["scope.userFuzzyLocation"]) {
                    this.tryLocateCurrent(true);
                  }
                }
              });
            }
          });
          return;
        }
        wx.authorize({
          scope: "scope.userFuzzyLocation",
          success: () => this.tryLocateCurrent(true),
          fail: () => {
            wx.showToast({ title: "未获取定位权限", icon: "none" });
          }
        });
      },
      fail: () => {
        wx.showToast({ title: "无法读取授权状态", icon: "none" });
      }
    });
  },

  tryLocateCurrent(showError) {
    wx.getFuzzyLocation({
      type: "gcj02",
      success: (res) => {
        wx.setStorageSync(LAST_REAL_LOC_KEY, {
          latitude: Number(res.latitude),
          longitude: Number(res.longitude),
          accuracy: Number.isFinite(Number(res.accuracy)) ? Number(res.accuracy) : null,
          updatedAt: Date.now()
        });
        this.setData({
          latitude: Number(res.latitude),
          longitude: Number(res.longitude),
          scale: 13,
          hasUserLocated: true
        });
      },
      fail: (err) => {
        const msg = err && err.errMsg ? String(err.errMsg) : "";
        if (showError && (msg.includes("auth deny") || msg.includes("permission denied"))) {
          wx.showToast({ title: "系统定位权限未开启", icon: "none" });
          return;
        }
        if (showError) {
          wx.showToast({ title: "定位失败，请稍后重试", icon: "none" });
        }
      }
    });
  },

  reloadMarkers() {
    rideService
      .listForHome({
        ...(this.data.listFilters || {}),
        direction: this.data.direction
      })
      .then((rows) => {
        const markerRideMap = {};
        let markerId = 1;
        const markers = (rows || [])
          .filter((r) => Number.isFinite(Number(r.from_lat)) && Number.isFinite(Number(r.from_lng)))
          .map((r) => {
            const id = markerId++;
            markerRideMap[id] = r.id;
            return {
              id,
              latitude: Number(r.from_lat),
              longitude: Number(r.from_lng),
              width: 30,
              height: 30,
              callout: {
                content: `${r.from} → ${r.to}`,
                color: "#1f1f1f",
                fontSize: 11,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: "#d9e6ff",
                bgColor: "#ffffff",
                padding: 6,
                display: "BYCLICK"
              }
            };
          });
        this._markerRideMap = markerRideMap;
        this.setData({ markers });
        if (!markers.length) {
          return;
        }
        if (this.data.hasUserLocated) {
          return;
        }
        const first = markers[0];
        this.setData({
          latitude: first.latitude,
          longitude: first.longitude
        });
      })
      .catch(() => {
        this._markerRideMap = {};
        this.setData({ markers: [] });
      });
  },

  onMarkerTap(e) {
    const id = Number(e.detail.markerId);
    const rideId = this._markerRideMap ? this._markerRideMap[id] : "";
    if (!rideId) {
      return;
    }
    wx.navigateTo({ url: `/pages/detail/detail?id=${rideId}` });
  }
});
