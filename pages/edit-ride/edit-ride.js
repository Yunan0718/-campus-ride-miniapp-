const rideService = require("../../services/rideService.js");
const homeListCache = require("../../utils/home-list-cache.js");
const {
  normalizeSeats,
  isFutureDepartAt,
  validateRequiredRouteText,
  validateOptionalRouteText
} = require("../../utils/validation.js");
const {
  HIGHWAY_FEE_OPTIONS_DRIVER,
  todayStr,
  TIME_OPTIONS,
  TIME_HOUR_LABELS,
  TIME_MINUTE_LABELS,
  highwayFeeOptionsByRole,
  normalizeHighwayFeeFromPriceNote,
  normalizeQuarterHourTime,
  quarterIndicesFromTime,
  timeFromQuarterIndices,
  splitDepartAt,
  chooseLocationOnMap
} = require("../../utils/ride-form.js");

Page({
  data: {
    rideId: "",
    role: "driver",
    fromText: "",
    pickupPoint: "",
    toText: "",
    priceNote: HIGHWAY_FEE_OPTIONS_DRIVER[0],
    highwayFeeOptions: HIGHWAY_FEE_OPTIONS_DRIVER.slice(),
    highwayFeeIndex: 0,
    minDate: todayStr(),
    maxDate: "2099-12-31",
    date: "",
    time: timeFromQuarterIndices(0, 0),
    timeHourLabels: TIME_HOUR_LABELS.slice(),
    timeMinuteLabels: TIME_MINUTE_LABELS.slice(),
    timeMultiRange: [TIME_HOUR_LABELS.slice(), TIME_MINUTE_LABELS.slice()],
    timeMultiIndex: [0, 0],
    timeHourIndex: 0,
    timeMinuteIndex: 0,
    timePillHour: TIME_HOUR_LABELS[0],
    timePillMinute: TIME_MINUTE_LABELS[0],
    seatsLeft: 1,
    carPlate: "",
    carModel: "",
    luggageNote: "",
    expectedPrice: "",
    note: "",
    fromLat: null,
    fromLng: null,
    pickupLat: null,
    pickupLng: null,
    toLat: null,
    toLng: null,
    vehiclePhotoLocalPath: "",
    vehiclePhotoExistingUrl: "",
    vehiclePhotoSavedFileId: "",
    vehiclePhotoRemoved: false,
    vehicleInfoText: ""
  },

  onLoad(options) {
    rideService.init();
    const id = options.id ? String(options.id) : "";
    if (!id) {
      wx.showToast({ title: "缺少行程", icon: "none" });
      setTimeout(() => wx.navigateBack(), 400);
      return;
    }
    rideService
      .getById(id)
      .then((ride) => {
        if (!ride) {
          wx.showToast({ title: "行程不存在", icon: "none" });
          setTimeout(() => wx.navigateBack(), 400);
          return;
        }
        const oid = rideService.ensureOpenId();
        if (String(ride.openid) !== String(oid)) {
          wx.showToast({ title: "仅可编辑本人行程", icon: "none" });
          setTimeout(() => wx.navigateBack(), 400);
          return;
        }
        const ts = ride.trip_status || "open";
        if (ride.status !== "active" || (ts !== "open" && ts !== "full")) {
          wx.showToast({ title: "当前状态不可编辑", icon: "none" });
          setTimeout(() => wx.navigateBack(), 400);
          return;
        }
        const { date, time } = splitDepartAt(ride.depart_at);
        const role = ride.role === "passenger" ? "passenger" : "driver";
        const feeOptions = highwayFeeOptionsByRole(role);
        const feeRaw = normalizeHighwayFeeFromPriceNote(ride.price_note);
        const safeFeeIndex = feeRaw.highwayFeeIndex >= feeOptions.length ? 0 : feeRaw.highwayFeeIndex;
        const normTime = normalizeQuarterHourTime(time) || TIME_OPTIONS[0];
        const tiPair = typeof quarterIndicesFromTime === "function" ? quarterIndicesFromTime(normTime) : null;
        const thi = Array.isArray(tiPair) ? (Number.isFinite(Number(tiPair[0])) ? Number(tiPair[0]) : 0) : 0;
        const tmi = Array.isArray(tiPair) ? (Number.isFinite(Number(tiPair[1])) ? Number(tiPair[1]) : 0) : 0;
        const vf = String(ride.vehicle_photo_file_id || "").trim();
        const savedFid = vf.startsWith("cloud://") ? vf : "";
        this.setData({
          rideId: id,
          role,
          fromText: ride.from || "",
          pickupPoint: ride.pickup_point || "",
          toText: ride.to || "",
          priceNote: feeOptions[safeFeeIndex],
          highwayFeeOptions: feeOptions.slice(),
          highwayFeeIndex: safeFeeIndex,
          date: date || todayStr(),
          time: normTime,
          timeHourIndex: thi,
          timeMinuteIndex: tmi,
          timePillHour: TIME_HOUR_LABELS[thi],
          timePillMinute: TIME_MINUTE_LABELS[tmi],
          timeHourLabels: TIME_HOUR_LABELS.slice(),
          timeMinuteLabels: TIME_MINUTE_LABELS.slice(),
          timeMultiRange: [TIME_HOUR_LABELS.slice(), TIME_MINUTE_LABELS.slice()],
          timeMultiIndex: [thi, tmi],
          seatsLeft: normalizeSeats(Number(ride.seats_left) || 1, ride.role),
          carPlate: String(ride.car_plate || ""),
          carModel: String(ride.car_model || ""),
          luggageNote: String(ride.luggage_note || ""),
          expectedPrice: String(ride.expected_price || ""),
          note: ride.note || "",
          fromLat: Number.isFinite(Number(ride.from_lat)) ? Number(ride.from_lat) : null,
          fromLng: Number.isFinite(Number(ride.from_lng)) ? Number(ride.from_lng) : null,
          pickupLat: Number.isFinite(Number(ride.pickup_lat)) ? Number(ride.pickup_lat) : null,
          pickupLng: Number.isFinite(Number(ride.pickup_lng)) ? Number(ride.pickup_lng) : null,
          toLat: Number.isFinite(Number(ride.to_lat)) ? Number(ride.to_lat) : null,
          toLng: Number.isFinite(Number(ride.to_lng)) ? Number(ride.to_lng) : null,
          vehiclePhotoLocalPath: "",
          vehiclePhotoExistingUrl: "",
          vehiclePhotoSavedFileId: savedFid,
          vehiclePhotoRemoved: false,
          vehicleInfoText: String(ride.vehicle_info_text || "")
        });
        if (savedFid && wx.cloud && typeof wx.cloud.getTempFileURL === "function") {
          wx.cloud
            .getTempFileURL({ fileList: [savedFid] })
            .then((res) => {
              const list = res && Array.isArray(res.fileList) ? res.fileList : [];
              const u = list[0] && list[0].tempFileURL ? String(list[0].tempFileURL) : "";
              if (u) {
                this.setData({ vehiclePhotoExistingUrl: u });
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        wx.showToast({ title: "加载失败", icon: "none" });
        setTimeout(() => wx.navigateBack(), 400);
      });
  },

  onFromInput(e) {
    this.setData({ fromText: e.detail.value, fromLat: null, fromLng: null });
  },

  onPickupInput(e) {
    this.setData({ pickupPoint: e.detail.value, pickupLat: null, pickupLng: null });
  },

  onToInput(e) {
    this.setData({ toText: e.detail.value, toLat: null, toLng: null });
  },

  onHighwayFeeTabTap(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (!Number.isFinite(idx)) {
      return;
    }
    const opts = Array.isArray(this.data.highwayFeeOptions) && this.data.highwayFeeOptions.length
      ? this.data.highwayFeeOptions
      : highwayFeeOptionsByRole(this.data.role === "passenger" ? "passenger" : "driver");
    const highwayFeeIndex = Math.max(0, Math.min(opts.length - 1, Math.floor(idx)));
    const priceNote = opts[highwayFeeIndex] || opts[0];
    this.setData({ highwayFeeIndex, priceNote });
  },

  onDateChange(e) {
    this.setData({ date: e.detail.value });
  },

  onTimeMultiChange(e) {
    const v = e && e.detail && Array.isArray(e.detail.value) ? e.detail.value : [0, 0];
    const hi = Math.max(0, Math.min(23, Number(v[0]) || 0));
    const mi = Math.max(0, Math.min(3, Number(v[1]) || 0));
    const time = timeFromQuarterIndices(hi, mi);
    this.setData({
      timeMultiIndex: [hi, mi],
      timeHourIndex: hi,
      timeMinuteIndex: mi,
      time,
      timePillHour: TIME_HOUR_LABELS[hi],
      timePillMinute: TIME_MINUTE_LABELS[mi]
    });
  },

  onSeatsInput(e) {
    const raw = e.detail.value;
    const n = raw === "" ? 1 : Number(raw);
    const seatsLeft = normalizeSeats(n, this.data.role);
    this.setData({ seatsLeft });
  },

  onNoteInput(e) {
    this.setData({ note: e.detail.value });
  },

  onCarPlateInput(e) {
    this.setData({ carPlate: String(e.detail.value || "") });
  },

  onCarModelInput(e) {
    this.setData({ carModel: String(e.detail.value || "") });
  },

  onVehicleInfoInput(e) {
    this.setData({ vehicleInfoText: String(e.detail.value || "") });
  },

  onChooseVehiclePhoto() {
    if (this.data.role !== "driver") {
      return;
    }
    wx.chooseImage({
      count: 1,
      sizeType: ["compressed"],
      sourceType: ["album", "camera"],
      success: (res) => {
        const paths = res && Array.isArray(res.tempFilePaths) ? res.tempFilePaths : [];
        const p = paths[0] ? String(paths[0]) : "";
        if (!p) {
          wx.showToast({ title: "未选择图片", icon: "none" });
          return;
        }
        this.setData({ vehiclePhotoLocalPath: p, vehiclePhotoRemoved: false });
      },
      fail: () => wx.showToast({ title: "选择图片失败", icon: "none" })
    });
  },

  onClearVehiclePhoto() {
    this.setData({
      vehiclePhotoLocalPath: "",
      vehiclePhotoExistingUrl: "",
      vehiclePhotoRemoved: true
    });
  },

  onPreviewVehiclePhotoEdit() {
    const cur = String(this.data.vehiclePhotoLocalPath || this.data.vehiclePhotoExistingUrl || "").trim();
    if (!cur) {
      return;
    }
    wx.previewImage({ urls: [cur], current: cur });
  },

  onLuggageNoteInput(e) {
    this.setData({ luggageNote: String(e.detail.value || "") });
  },

  onExpectedPriceInput(e) {
    const v = String(e.detail.value || "").replace(/[^\d.]/g, "").slice(0, 12);
    this.setData({ expectedPrice: v });
  },

  ensureLocationPermission(cb) {
    if (typeof cb === "function") {
      cb();
    }
  },

  pickLocation(target) {
    this.ensureLocationPermission(() => chooseLocationOnMap(this, target));
  },

  onPickFromMap() {
    this.pickLocation("from");
  },

  onPickPickupMap() {
    this.pickLocation("pickup");
  },

  onPickToMap() {
    this.pickLocation("to");
  },

  clearPoint(e) {
    const target = e.currentTarget.dataset.target;
    if (target === "from") {
      this.setData({ fromLat: null, fromLng: null });
    } else if (target === "pickup") {
      this.setData({ pickupLat: null, pickupLng: null });
    } else {
      this.setData({ toLat: null, toLng: null });
    }
  },

  previewPoint(e) {
    const target = e.currentTarget.dataset.target;
    let lat = null;
    let lng = null;
    let name = "";
    if (target === "from") {
      lat = this.data.fromLat;
      lng = this.data.fromLng;
      name = this.data.fromText || "出发地";
    } else if (target === "pickup") {
      lat = this.data.pickupLat;
      lng = this.data.pickupLng;
      name = this.data.pickupPoint || "上车点";
    } else {
      lat = this.data.toLat;
      lng = this.data.toLng;
      name = this.data.toText || "目的地";
    }
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      wx.showToast({ title: "请先选择地图点位", icon: "none" });
      return;
    }
    wx.openLocation({
      latitude: Number(lat),
      longitude: Number(lng),
      name,
      address: name,
      fail: () => wx.showToast({ title: "无法打开地图", icon: "none" })
    });
  },

  onSave() {
    const {
      rideId,
      role,
      fromText,
      pickupPoint,
      toText,
      priceNote,
      date,
      time,
      seatsLeft,
      carPlate,
      carModel,
      luggageNote,
      expectedPrice,
      note
    } = this.data;
    const fromRes = validateRequiredRouteText(fromText, "出发地");
    if (!fromRes.ok) {
      wx.showToast({ title: fromRes.message, icon: "none" });
      return;
    }
    const pickRes = validateOptionalRouteText(pickupPoint, "上车点");
    if (!pickRes.ok) {
      wx.showToast({ title: pickRes.message, icon: "none" });
      return;
    }
    const toRes = validateRequiredRouteText(toText, "目的地");
    if (!toRes.ok) {
      wx.showToast({ title: toRes.message, icon: "none" });
      return;
    }
    if (!Number.isFinite(Number(this.data.fromLat)) || !Number.isFinite(Number(this.data.fromLng))) {
      wx.showToast({ title: "请先地图选择出发地", icon: "none" });
      return;
    }
    if (!Number.isFinite(Number(this.data.toLat)) || !Number.isFinite(Number(this.data.toLng))) {
      wx.showToast({ title: "请先地图选择目的地", icon: "none" });
      return;
    }
    const departAt = `${date} ${time}`;
    if (!isFutureDepartAt(departAt)) {
      wx.showToast({ title: "出发时间须晚于当前至少 30 分钟", icon: "none" });
      return;
    }
    if (role === "driver" && !String(carPlate || "").trim()) {
      wx.showToast({ title: "请填写车牌号", icon: "none" });
      return;
    }

    /** @type {Record<string, unknown>} */
    const basePatch = {
      from: fromRes.value,
      pickup_point: pickRes.value,
      to: toRes.value,
      depart_at: departAt,
      seats_left: normalizeSeats(seatsLeft, role),
      car_plate: String(carPlate || "").trim().slice(0, 20),
      car_model: String(carModel || "").trim().slice(0, 30),
      luggage_note: String(luggageNote || "").trim().slice(0, 40),
      expected_price: String(expectedPrice || "").trim().slice(0, 12),
      note: String(note || "").trim(),
      price_note: String(priceNote || "").trim(),
      from_lat: this.data.fromLat,
      from_lng: this.data.fromLng,
      pickup_lat: this.data.pickupLat,
      pickup_lng: this.data.pickupLng,
      to_lat: this.data.toLat,
      to_lng: this.data.toLng
    };

    const resolveVehiclePhotoFileId = () => {
      const local = String(this.data.vehiclePhotoLocalPath || "").trim();
      if (local) {
        if (!wx.cloud || typeof wx.cloud.uploadFile !== "function") {
          return Promise.reject(new Error("no_cloud"));
        }
        const oid = rideService.ensureOpenId();
        return wx.cloud
          .uploadFile({
            cloudPath: `ride-vehicle/${oid}/${Date.now()}.jpg`,
            filePath: local
          })
          .then((up) => {
            const fileID = up && up.fileID ? String(up.fileID) : "";
            if (!fileID) {
              return Promise.reject(new Error("upload_bad"));
            }
            return fileID;
          });
      }
      if (this.data.vehiclePhotoRemoved) {
        return Promise.resolve("");
      }
      return Promise.resolve(String(this.data.vehiclePhotoSavedFileId || "").trim());
    };

    const finishWithPhotoId = (photoFileId) => {
      const patch = { ...basePatch };
      if (role === "driver") {
        patch.vehicle_info_text = String(this.data.vehicleInfoText || "").trim().slice(0, 200);
        const fid = String(photoFileId || "").trim();
        patch.vehicle_photo_file_id = fid.startsWith("cloud://") ? fid.slice(0, 500) : "";
      }
      return rideService.updateRide(rideId, patch).then((ok) => {
        if (!ok) {
          wx.showToast({ title: "保存失败", icon: "none" });
          return;
        }
        homeListCache.clear();
        wx.showToast({ title: "已保存", icon: "success" });
        setTimeout(() => wx.navigateBack(), 400);
      });
    };

    wx.showLoading({ title: "保存中", mask: true });
    resolveVehiclePhotoFileId()
      .then((fid) => finishWithPhotoId(fid))
      .catch((err) => {
        const code = err && typeof err === "object" && "message" in err ? String(err.message) : "";
        if (code === "no_cloud") {
          wx.showToast({ title: "云能力不可用", icon: "none" });
          return;
        }
        if (code === "upload_bad") {
          wx.showToast({ title: "车辆图片上传失败", icon: "none" });
          return;
        }
        wx.showToast({ title: "保存失败", icon: "none" });
      })
      .finally(() => wx.hideLoading());
  }
});
