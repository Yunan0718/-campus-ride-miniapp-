const certStore = require("../../services/cert-store.js");
const driverCertStore = require("../../services/driver-cert-store.js");
const reportStore = require("../../services/report-store.js");
const blockAppealStore = require("../../services/block-appeal-store.js");
const rideService = require("../../services/rideService.js");
const adminStore = require("../../services/admin-store.js");

Page({
  data: {
    studentCerts: [],
    driverCerts: [],
    reports: [],
    reviewedReports: [],
    reviewedReportsView: [],
    reviewedReportFilter: "all",
    currentOpenid: "",
    isAdmin: false,
    isSuperAdmin: false,
    admins: [],
    newAdminOpenid: "",
    dashboardStats: null,
    dashboardLoading: false,
    reviewLoading: false,
    blockAppeals: [],
    blockAppealsReviewed: []
  },

  onShow() {
    const currentOpenid = rideService.ensureOpenId();
    adminStore.refreshFromCloud().then(() => {
      const isAdmin = adminStore.isAdmin(currentOpenid);
      const isSuperAdmin = adminStore.isSuperAdmin(currentOpenid);
      const admins = adminStore.listAdminsForView(currentOpenid);

      if (!isAdmin) {
        this.setData({
          currentOpenid,
          isAdmin,
          isSuperAdmin,
          admins,
          studentCerts: [],
          driverCerts: [],
          reports: [],
          reviewedReports: []
        });
        return;
      }

      this.setData({
        currentOpenid,
        isAdmin,
        isSuperAdmin,
        admins
      });
      this.setData({ dashboardLoading: true });
      wx.cloud
        .callFunction({ name: "adminDashboardStats", data: {} })
        .then((res) => {
          const out = res && res.result ? res.result : {};
          if (out.ok && out.stats) {
            this.setData({ dashboardStats: out.stats });
          }
        })
        .catch(() => {})
        .finally(() => this.setData({ dashboardLoading: false }));

      this.setData({ reviewLoading: true });
      this.loadReviewData();
    });
  },

  formatTime(ts) {
    const n = Number(ts) || 0;
    if (!n) {
      return "—";
    }
    try {
      return new Date(n).toLocaleString();
    } catch {
      return "—";
    }
  },

  loadReviewData() {
    Promise.all([
      certStore.listPendingForAdmin(),
      driverCertStore.listPendingForAdmin(),
      reportStore.listPendingReview(),
      reportStore.listReviewed(),
      blockAppealStore.listPending(),
      blockAppealStore.listReviewed()
    ])
      .then((arr) => {
        const studentRaw = Array.isArray(arr) ? arr[0] : [];
        const driverRaw = Array.isArray(arr) ? arr[1] : [];
        const reports = Array.isArray(arr) ? arr[2] : [];
        const reviewedReports = Array.isArray(arr) ? arr[3] : [];
        const blockAppealsRaw = Array.isArray(arr) ? arr[4] : [];
        const blockAppealsReviewedRaw = Array.isArray(arr) ? arr[5] : [];
        const applyReviewedFilter = (list, filter) => {
          const rows = Array.isArray(list) ? list : [];
          if (filter === "valid") {
            return rows.filter((x) => String(x.review_result) === "valid");
          }
          if (filter === "offline") {
            return rows.filter((x) => String(x.ride_action) === "offline");
          }
          if (filter === "target_action") {
            return rows.filter((x) => String(x.target_action || "none") !== "none");
          }
          return rows;
        };
        const nextFilter = String(this.data.reviewedReportFilter || "all");
        const reviewedReportsView = applyReviewedFilter(reviewedReports, nextFilter);
        const buildStudentRow = (c) => ({
          id: c.id,
          real_name: c.real_name,
          student_id: c.student_id,
          openid_full: String(c.openid || ""),
          created_at: Number(c.created_at) || 0,
          submitTimeText: this.formatTime(c.created_at),
          proof_file_id: String(c.proof_file_id || ""),
          proof_src: String((c && c.proof_temp_url) || "").trim(),
          sec_risk_flag: Boolean(c && c.sec_risk_flag),
          sec_risk_reason: String((c && c.sec_risk_reason) || "")
        });
        const buildDriverRow = (c) => ({
          id: c.id,
          real_name: c.real_name,
          driver_license_no: c.driver_license_no,
          openid_full: String(c.openid || ""),
          created_at: Number(c.created_at) || 0,
          submitTimeText: this.formatTime(c.created_at),
          id_card_file_id: String(c.id_card_file_id || ""),
          id_card_src: String((c && c.id_card_temp_url) || "").trim(),
          driver_license_file_id: String(c.driver_license_file_id || ""),
          driver_license_src: String((c && c.driver_license_temp_url) || "").trim(),
          vehicle_license_file_id: String(c.vehicle_license_file_id || ""),
          vehicle_license_src: String((c && c.vehicle_license_temp_url) || "").trim(),
          sec_risk_flag: Boolean(c && c.sec_risk_flag),
          sec_risk_reason: String((c && c.sec_risk_reason) || "")
        });
        let studentCerts = studentRaw.map((c) => buildStudentRow(c));
        let driverCerts = driverRaw.map((c) => buildDriverRow(c));
        const blockAppeals = (Array.isArray(blockAppealsRaw) ? blockAppealsRaw : []).map((x) => ({
          id: String(x.id || ""),
          openid: String(x.openid || ""),
          detail: String(x.detail || ""),
          createdAtText: this.formatTime(x.created_at)
        }));
        const blockAppealsReviewed = (Array.isArray(blockAppealsReviewedRaw) ? blockAppealsReviewedRaw : []).map((x) => ({
          id: String(x.id || ""),
          openid: String(x.openid || ""),
          detail: String(x.detail || ""),
          status: String(x.status || ""),
          reviewNote: String(x.review_note || ""),
          reviewedBy: String(x.reviewed_by || ""),
          reviewedAtText: this.formatTime(x.reviewed_at)
        }));
        const fallbackIds = [];
        studentRaw.forEach((c) => {
          const fid = String(c.proof_file_id || "").trim();
          const src = String((c && c.proof_temp_url) || "").trim();
          if (fid && !src) {
            fallbackIds.push(fid);
          }
        });
        driverRaw.forEach((c) => {
          const iFid = String(c.id_card_file_id || "").trim();
          const dFid = String(c.driver_license_file_id || "").trim();
          const vFid = String(c.vehicle_license_file_id || "").trim();
          const iSrc = String((c && c.id_card_temp_url) || "").trim();
          const dSrc = String((c && c.driver_license_temp_url) || "").trim();
          const vSrc = String((c && c.vehicle_license_temp_url) || "").trim();
          if (iFid && !iSrc) {
            fallbackIds.push(iFid);
          }
          if (dFid && !dSrc) {
            fallbackIds.push(dFid);
          }
          if (vFid && !vSrc) {
            fallbackIds.push(vFid);
          }
        });
        if (!fallbackIds.length || !wx.cloud || typeof wx.cloud.getTempFileURL !== "function") {
          this.setData({
            studentCerts,
            driverCerts,
            reports,
            reviewedReports,
            reviewedReportsView,
            blockAppeals,
            blockAppealsReviewed
          });
          return;
        }
        wx.cloud.getTempFileURL({
          fileList: fallbackIds,
          success: (res) => {
            const m = {};
            (res.fileList || []).forEach((f) => {
              if (f.fileID && f.tempFileURL) {
                m[f.fileID] = f.tempFileURL;
              }
            });
            studentCerts = studentCerts.map((row) => {
              const proofSrc = row.proof_src || m[row.proof_file_id] || "";
              return { ...row, proof_src: proofSrc };
            });
            driverCerts = driverCerts.map((row) => {
              const idCardSrc = row.id_card_src || m[row.id_card_file_id] || "";
              const driverSrc = row.driver_license_src || m[row.driver_license_file_id] || "";
              const vehicleSrc = row.vehicle_license_src || m[row.vehicle_license_file_id] || "";
              return {
                ...row,
                id_card_src: idCardSrc,
                driver_license_src: driverSrc,
                vehicle_license_src: vehicleSrc
              };
            });
            this.setData({
              studentCerts,
              driverCerts,
              reports,
              reviewedReports,
              reviewedReportsView,
              blockAppeals,
              blockAppealsReviewed
            });
          },
          fail: () => {
            this.setData({
              studentCerts,
              driverCerts,
              reports,
              reviewedReports,
              reviewedReportsView,
              blockAppeals,
              blockAppealsReviewed
            });
          }
        });
      })
      .catch(() => {
        this.setData({
          studentCerts: [],
          driverCerts: [],
          reports: [],
          reviewedReports: [],
          reviewedReportsView: [],
          blockAppeals: [],
          blockAppealsReviewed: []
        });
      })
      .finally(() => this.setData({ reviewLoading: false }));
  },

  onReviewBlockAppeal(e) {
    if (!this.data.isAdmin) {
      wx.showToast({ title: "无权限", icon: "none" });
      return;
    }
    const id = String(e.currentTarget.dataset.id || "");
    const result = String(e.currentTarget.dataset.result || "") === "approved" ? "approved" : "rejected";
    wx.showModal({
      title: result === "approved" ? "通过申诉" : "驳回申诉",
      editable: true,
      placeholderText: "请填写处理说明",
      success: (res) => {
        if (!res.confirm) return;
        const note = String(res.content || "").trim();
        if (!note) {
          wx.showToast({ title: "请填写处理说明", icon: "none" });
          return;
        }
        blockAppealStore.review(id, result, note).then((r) => {
          if (!r.ok) {
            wx.showToast({ title: r.message || "处理失败", icon: "none" });
            return;
          }
          wx.showToast({ title: "已处理", icon: "none" });
          this.loadReviewData();
        });
      }
    });
  },

  onReviewedFilterChange(e) {
    const f = String(e.currentTarget.dataset.filter || "all");
    const filter = f === "valid" || f === "offline" || f === "target_action" ? f : "all";
    const rows = Array.isArray(this.data.reviewedReports) ? this.data.reviewedReports : [];
    const reviewedReportsView =
      filter === "valid"
        ? rows.filter((x) => String(x.review_result) === "valid")
        : filter === "offline"
          ? rows.filter((x) => String(x.ride_action) === "offline")
          : filter === "target_action"
            ? rows.filter((x) => String(x.target_action || "none") !== "none")
          : rows;
    this.setData({ reviewedReportFilter: filter, reviewedReportsView });
  },

  onInputAdminOpenid(e) {
    this.setData({ newAdminOpenid: String(e.detail.value || "").trim() });
  },

  onAddAdmin() {
    const { currentOpenid, newAdminOpenid } = this.data;
    adminStore.addAdmin(currentOpenid, newAdminOpenid).then((ret) => {
      if (!ret.ok) {
        wx.showToast({ title: ret.message || "添加失败", icon: "none" });
        return;
      }
      wx.showToast({ title: "添加成功", icon: "success" });
      this.setData({ newAdminOpenid: "" });
      this.onShow();
    });
  },

  onRemoveAdmin(e) {
    const targetOpenid = String(e.currentTarget.dataset.oid || "");
    const { currentOpenid } = this.data;
    wx.showModal({
      title: "确认移除",
      content: `确认移除管理员：${targetOpenid}？`,
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        adminStore.removeAdmin(currentOpenid, targetOpenid).then((ret) => {
          if (!ret.ok) {
            wx.showToast({ title: ret.message || "移除失败", icon: "none" });
            return;
          }
          wx.showToast({ title: "已移除", icon: "none" });
          this.onShow();
        });
      }
    });
  },

  onApproveStudentCert(e) {
    if (!this.data.isAdmin) {
      wx.showToast({ title: "无权限", icon: "none" });
      return;
    }
    const id = e.currentTarget.dataset.id;
    certStore.reviewCert(id, "approved", "").then((ok) => {
      if (ok) {
        wx.showToast({ title: "已通过", icon: "success" });
        this.onShow();
      } else {
        wx.showToast({ title: "操作失败", icon: "none" });
      }
    });
  },

  promptRejectReason(options) {
    const { title, placeholder, submit } = options || {};
    wx.showModal({
      title: String(title || "填写拒绝原因"),
      editable: true,
      placeholderText: String(placeholder || "请输入拒绝原因"),
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        const note = String(res.content || "").trim();
        if (!note) {
          wx.showToast({ title: "请填写拒绝原因", icon: "none" });
          return;
        }
        Promise.resolve(submit ? submit(note) : false).then((ok) => {
          if (ok) {
            wx.showToast({ title: "已拒绝", icon: "none" });
            this.onShow();
          } else {
            wx.showToast({ title: "操作失败", icon: "none" });
          }
        });
      }
    });
  },

  onRejectStudentCert(e) {
    if (!this.data.isAdmin) {
      wx.showToast({ title: "无权限", icon: "none" });
      return;
    }
    const id = e.currentTarget.dataset.id;
    this.promptRejectReason({
      title: "拒绝学生认证",
      placeholder: "请输入拒绝原因（如：学号与证明不一致）",
      submit: (note) => certStore.reviewCert(id, "rejected", note)
    });
  },

  onApproveDriverCert(e) {
    if (!this.data.isAdmin) {
      wx.showToast({ title: "无权限", icon: "none" });
      return;
    }
    const id = e.currentTarget.dataset.id;
    driverCertStore.reviewCert(id, "approved", "").then((ok) => {
      if (ok) {
        wx.showToast({ title: "已通过", icon: "success" });
        this.onShow();
      } else {
        wx.showToast({ title: "操作失败", icon: "none" });
      }
    });
  },

  onRejectDriverCert(e) {
    if (!this.data.isAdmin) {
      wx.showToast({ title: "无权限", icon: "none" });
      return;
    }
    const id = e.currentTarget.dataset.id;
    this.promptRejectReason({
      title: "拒绝司机认证",
      placeholder: "请输入拒绝原因（如：证件信息不清晰）",
      submit: (note) => driverCertStore.reviewCert(id, "rejected", note)
    });
  },

  onMarkReport(e) {
    if (!this.data.isAdmin) {
      wx.showToast({ title: "无权限", icon: "none" });
      return;
    }
    const id = e.currentTarget.dataset.id;
    const rideId = String(e.currentTarget.dataset.rideid || "");
    wx.showActionSheet({
      itemList: ["确认违规", "举报不成立"],
      success: (sheetRes) => {
        const idx = Number(sheetRes.tapIndex);
        const result = idx === 1 ? "invalid" : "valid";
        const pickRideActionAndSubmit = (note) => {
          if (result !== "valid") {
            return reportStore.markReviewed(id, result, note, "none", "none");
          }
          return new Promise((resolve) => {
            wx.showActionSheet({
              itemList: ["仅记录处理", "下架该行程"],
              success: (actionRes) => {
                const actionIdx = Number(actionRes.tapIndex);
                const rideAction = actionIdx === 1 && rideId ? "offline" : "none";
                wx.showActionSheet({
                  itemList: ["仅记录处理", "警告被举报人", "限制发布 7 天", "限制发布 30 天"],
                  success: (targetRes) => {
                    const tIdx = Number(targetRes.tapIndex);
                    const targetAction =
                      tIdx === 1
                        ? "warn"
                        : tIdx === 2
                          ? "ban_publish_7d"
                          : tIdx === 3
                            ? "ban_publish_30d"
                            : "none";
                    reportStore.markReviewed(id, result, note, rideAction, targetAction).then(resolve);
                  },
                  fail: () => resolve({ ok: false, message: "已取消处理" })
                });
              },
              fail: () => resolve({ ok: false, message: "已取消处理" })
            });
          });
        };
        const title = result === "valid" ? "处理举报（确认违规）" : "处理举报（举报不成立）";
        const placeholder =
          result === "valid"
            ? "请输入处理说明（如：已警告并记录）"
            : "请输入处理说明（如：证据不足）";
        wx.showModal({
          title,
          editable: true,
          placeholderText: placeholder,
          success: (modalRes) => {
            if (!modalRes.confirm) {
              return;
            }
            const note = String(modalRes.content || "").trim();
            if (!note) {
              wx.showToast({ title: "请填写处理说明", icon: "none" });
              return;
            }
            pickRideActionAndSubmit(note).then((ret) => {
              if (ret && ret.ok) {
                wx.showToast({ title: "已处理", icon: "none" });
                this.onShow();
              } else {
                wx.showToast({ title: (ret && ret.message) || "操作失败", icon: "none" });
              }
            });
          }
        });
      }
    });
  },

  onCopyText(e) {
    const text = String(e.currentTarget.dataset.text || "").trim();
    if (!text) {
      wx.showToast({ title: "无可复制内容", icon: "none" });
      return;
    }
    wx.setClipboardData({
      data: text,
      success: () => wx.showToast({ title: "已复制", icon: "success" }),
      fail: () => wx.showToast({ title: "复制失败", icon: "none" })
    });
  },

  onPreviewCertProof(e) {
    const url = String(e.currentTarget.dataset.src || "").trim();
    if (!url) {
      return;
    }
    wx.previewImage({
      current: url,
      urls: [url]
    });
  }
});
