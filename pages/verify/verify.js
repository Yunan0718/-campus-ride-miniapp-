const rideService = require("../../services/rideService.js");
const certStore = require("../../services/cert-store.js");

Page({
  data: {
    realName: "",
    studentId: "",
    imagePath: "",
    statusText: "未提交",
    statusSub: "",
    canSubmit: true
  },

  onShow() {
    rideService.init();
    const oid = rideService.ensureOpenId();
    certStore.getLatest().then((latest) => {
      if (!latest) {
        this.setData({
          statusText: "未提交",
          statusSub: "请填写真实信息并上传能证明学生身份的截图",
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
          statusSub: latest.review_note || "可优先获得同行信任",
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

  onStudentId(e) {
    this.setData({ studentId: e.detail.value });
  },

  chooseImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ["compressed"],
      success: (res) => {
        const p = res.tempFilePaths[0];
        if (p) {
          this.setData({ imagePath: p });
        }
      }
    });
  },

  submit() {
    if (!this.data.canSubmit) {
      wx.showToast({ title: "当前不可重复提交", icon: "none" });
      return;
    }
    const oid = rideService.ensureOpenId();
    const realName = String(this.data.realName || "").trim();
    const studentId = String(this.data.studentId || "").trim();
    const imagePath = String(this.data.imagePath || "").trim();
    if (!realName || !studentId) {
      wx.showToast({ title: "请填写姓名与学号", icon: "none" });
      return;
    }
    if (!imagePath) {
      wx.showToast({ title: "请上传证明材料", icon: "none" });
      return;
    }
    if (!wx.cloud || typeof wx.cloud.uploadFile !== "function") {
      wx.showToast({ title: "云能力不可用", icon: "none" });
      return;
    }
    wx.showLoading({ title: "上传中", mask: true });
    const cloudPath = `cert-proofs/${oid}/${Date.now()}.jpg`;
    wx.cloud
      .uploadFile({
        cloudPath,
        filePath: imagePath
      })
      .then((up) => {
        const fileID = up && up.fileID ? String(up.fileID) : "";
        if (!fileID) {
          wx.showToast({ title: "上传失败", icon: "none" });
          return;
        }
        return certStore
          .submitWithProofFile({
            realName,
            studentId,
            proofFileId: fileID
          })
          .then((r) => {
            if (!r.ok) {
              wx.showToast({ title: r.message || "提交失败", icon: "none" });
              return;
            }
            this.setData({ realName: "", studentId: "", imagePath: "" });
            wx.showToast({ title: "已提交", icon: "success" });
            this.onShow();
          });
      })
      .catch(() => wx.showToast({ title: "上传或提交失败", icon: "none" }))
      .finally(() => wx.hideLoading());
  }
});
