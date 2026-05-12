const rideService = require("../../services/rideService.js");
const driverCertStore = require("../../services/driver-cert-store.js");
const authStore = require("../../services/auth-store.js");

Page({
  data: {
    realName: "",
    driverLicenseNo: "",
    idCardImagePath: "",
    driverLicenseImagePath: "",
    vehicleLicenseImagePath: "",
    statusText: "未提交",
    statusSub: "",
    canSubmit: true
  },

  onShow() {
    const ok = authStore.ensureLogin({
      reason: "司机认证需要先登录",
      redirectUrl: "/pages/driver-verify/driver-verify"
    });
    if (!ok) {
      return;
    }
    rideService.init();
    driverCertStore.getLatest().then((latest) => {
      if (!latest) {
        this.setData({
          statusText: "未提交",
          statusSub: "请填写真实信息并上传身份证、驾驶证、行驶证照片",
          canSubmit: true
        });
        return;
      }
      if (latest.status === "pending") {
        this.setData({
          statusText: "审核中",
          statusSub: `提交时间：${new Date(latest.created_at).toLocaleString()}`,
          canSubmit: false
        });
        return;
      }
      if (latest.status === "approved") {
        this.setData({
          statusText: "已通过",
          statusSub: latest.review_note || "你已通过司机认证，可发布司机行程",
          canSubmit: false
        });
        return;
      }
      this.setData({
        statusText: "未通过",
        statusSub: latest.review_note || "可修改资料后重新提交",
        canSubmit: true
      });
    });
  },

  onRealName(e) {
    this.setData({ realName: e.detail.value });
  },

  onDriverLicenseNo(e) {
    this.setData({ driverLicenseNo: e.detail.value });
  },

  chooseIdCardImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ["compressed"],
      success: (res) => {
        const p = res.tempFilePaths[0];
        if (p) {
          this.setData({ idCardImagePath: p });
        }
      }
    });
  },

  chooseDriverLicenseImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ["compressed"],
      success: (res) => {
        const p = res.tempFilePaths[0];
        if (p) {
          this.setData({ driverLicenseImagePath: p });
        }
      }
    });
  },

  chooseVehicleLicenseImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ["compressed"],
      success: (res) => {
        const p = res.tempFilePaths[0];
        if (p) {
          this.setData({ vehicleLicenseImagePath: p });
        }
      }
    });
  },

  submit() {
    const ok = authStore.ensureLogin({
      reason: "提交司机认证需要先登录",
      redirectUrl: "/pages/driver-verify/driver-verify"
    });
    if (!ok) {
      return;
    }
    if (!this.data.canSubmit) {
      wx.showToast({ title: "当前不可重复提交", icon: "none" });
      return;
    }
    const oid = rideService.ensureOpenId();
    if (!oid) {
      wx.showToast({ title: "登录状态异常，请重新登录", icon: "none" });
      return;
    }
    const realName = String(this.data.realName || "").trim();
    const driverLicenseNo = String(this.data.driverLicenseNo || "").trim();
    const idCardImagePath = String(this.data.idCardImagePath || "").trim();
    const driverLicenseImagePath = String(this.data.driverLicenseImagePath || "").trim();
    const vehicleLicenseImagePath = String(this.data.vehicleLicenseImagePath || "").trim();
    if (!realName || !driverLicenseNo) {
      wx.showToast({ title: "请填写姓名与驾驶证号", icon: "none" });
      return;
    }
    if (!idCardImagePath) {
      wx.showToast({ title: "请上传身份证照片", icon: "none" });
      return;
    }
    if (!driverLicenseImagePath) {
      wx.showToast({ title: "请上传驾驶证照片", icon: "none" });
      return;
    }
    if (!vehicleLicenseImagePath) {
      wx.showToast({ title: "请上传行驶证照片", icon: "none" });
      return;
    }
    if (!wx.cloud || typeof wx.cloud.uploadFile !== "function") {
      wx.showToast({ title: "云能力不可用", icon: "none" });
      return;
    }
    wx.showLoading({ title: "上传中", mask: true });
    const now = Date.now();
    Promise.all([
      wx.cloud.uploadFile({
        cloudPath: `driver-cert/${oid}/${now}-id-card.jpg`,
        filePath: idCardImagePath
      }),
      wx.cloud.uploadFile({
        cloudPath: `driver-cert/${oid}/${now}-driver.jpg`,
        filePath: driverLicenseImagePath
      }),
      wx.cloud.uploadFile({
        cloudPath: `driver-cert/${oid}/${now}-vehicle.jpg`,
        filePath: vehicleLicenseImagePath
      })
    ])
      .then((arr) => {
        const idCardUp = Array.isArray(arr) ? arr[0] : null;
        const driverUp = Array.isArray(arr) ? arr[1] : null;
        const vehicleUp = Array.isArray(arr) ? arr[2] : null;
        const idCardFileID = idCardUp && idCardUp.fileID ? String(idCardUp.fileID) : "";
        const driverFileID = driverUp && driverUp.fileID ? String(driverUp.fileID) : "";
        const vehicleFileID = vehicleUp && vehicleUp.fileID ? String(vehicleUp.fileID) : "";
        if (!idCardFileID || !driverFileID || !vehicleFileID) {
          wx.showToast({ title: "上传失败", icon: "none" });
          return;
        }
        return driverCertStore
          .submitWithProofFiles({
            realName,
            driverLicenseNo,
            idCardFileId: idCardFileID,
            driverLicenseFileId: driverFileID,
            vehicleLicenseFileId: vehicleFileID
          })
          .then((r) => {
            if (!r.ok) {
              wx.showToast({ title: r.message || "提交失败", icon: "none" });
              return;
            }
            this.setData({
              realName: "",
              driverLicenseNo: "",
              idCardImagePath: "",
              driverLicenseImagePath: "",
              vehicleLicenseImagePath: ""
            });
            wx.showToast({ title: "已提交", icon: "success" });
            this.onShow();
          });
      })
      .catch((err) => {
        const msg =
          err && typeof err === "object"
            ? String(err.errMsg || err.message || "")
            : String(err || "");
        wx.showToast({ title: msg ? `失败：${msg.slice(0, 24)}` : "上传或提交失败", icon: "none", duration: 2600 });
      })
      .finally(() => wx.hideLoading());
  }
});
