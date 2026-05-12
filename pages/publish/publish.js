const rideService = require("../../services/rideService.js");
const homeListCache = require("../../utils/home-list-cache.js");
const messageCenter = require("../../utils/message-center.js");
const { refreshMessageBadge } = require("../../utils/tabbar-badge.js");
const recentRoutes = require("../../utils/recent-routes.js");
const publishDraft = require("../../utils/publish-draft.js");
const driverCertStore = require("../../services/driver-cert-store.js");
const {
  normalizeSeats,
  isFutureDepartAt,
  validateRequiredRouteText,
  validateOptionalRouteText
} = require("../../utils/validation.js");
const { requestPublisherSubscribe } = require("../../utils/subscribe-message.js");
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
  chooseLocationOnMap
} = require("../../utils/ride-form.js");

/** 仅用于恢复旧版草稿（曾为下拉站点） */
const LEGACY_PUBLISH_POINTS = ["学校北门", "学校南门", "高铁站", "机场"];

const ROLE_OPTIONS = [
  { label: "我是司机", value: "driver" },
  { label: "我是乘客", value: "passenger" }
];

/**
 * 导航栏展示当前发布方向（无大卡片时仍可知离校/返校）
 * @param {"leave"|"return"} direction
 */
function publishNavTitle(direction) {
  return direction === "return" ? "发布行程 · 返校" : "发布行程 · 离校";
}

/**
 * 提交前校验，给出可读的失败原因。
 * @param {Record<string, unknown>} data
 * @returns {{ ok: boolean, message: string }}
 */
function validatePublishData(data) {
  const role = String(data.role || "driver");
  const fromText = String(data.fromText || "").trim();
  const toText = String(data.toText || "").trim();
  const date = String(data.date || "").trim();
  const time = String(data.time || "").trim();
  const seatsLeft = Number(data.seatsLeft);

  if (!fromText) {
    return { ok: false, message: "请填写出发地" };
  }
  if (!toText) {
    return { ok: false, message: "请填写目的地" };
  }
  if (!Number.isFinite(Number(data.fromLat)) || !Number.isFinite(Number(data.fromLng))) {
    return { ok: false, message: "请通过地图选择出发地" };
  }
  if (!Number.isFinite(Number(data.toLat)) || !Number.isFinite(Number(data.toLng))) {
    return { ok: false, message: "请通过地图选择目的地" };
  }
  if (!date) {
    return { ok: false, message: "请选择日期" };
  }
  if (!time) {
    return { ok: false, message: "请选择时间" };
  }

  const seatsOk = normalizeSeats(seatsLeft, role) >= 1;
  if (!seatsOk) {
    return { ok: false, message: "请填写正确的人数/余座" };
  }

  const departAt = `${date} ${time}`;
  if (!isFutureDepartAt(departAt)) {
    return { ok: false, message: "出发时间需晚于当前至少 30 分钟" };
  }

  if (role === "driver") {
    const plate = String(data.carPlate || "").trim();
    if (!plate) {
      return { ok: false, message: "请填写车牌号" };
    }
  }

  return { ok: true, message: "" };
}

Page({
  data: {
    direction: "leave",
    roleOptions: ROLE_OPTIONS.map((o) => ({ label: o.label, value: o.value })),
    role: "driver",
    seatsLabel: "余座",
    fromText: "",
    pickupPoint: "",
    toText: "",
    minDate: todayStr(),
    maxDate: "2099-12-31",
    /** 空字符串时部分基础库 date picker 会异常，默认今天便于修改 */
    date: todayStr(),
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
    priceNote: HIGHWAY_FEE_OPTIONS_DRIVER[0],
    highwayFeeOptions: HIGHWAY_FEE_OPTIONS_DRIVER.slice(),
    highwayFeeIndex: 0,
    fromLat: null,
    fromLng: null,
    pickupLat: null,
    pickupLng: null,
    toLat: null,
    toLng: null,
    vehiclePhotoLocalPath: "",
    vehicleInfoText: "",
    submitDisabled: true,
    recentRouteItems: []
  },

  onLoad(options) {
    rideService.init();
    const direction = options.direction === "return" ? "return" : "leave";
    this.setData({ direction }, () => {
      wx.setNavigationBarTitle({ title: publishNavTitle(direction) });
      this.applyRecentRoutesForDirection();
      this.tryRestoreDraft(direction);
      this.updateSubmitState();
    });
  },

  onShow() {
    this.applyRecentRoutesForDirection();
  },

  noop() {},

  /**
   * 向视图层注入 range 数组的浅拷贝，降低基础库 3.15+ 与「多 picker + 多 input」组合时的渲染异常概率。
   */
  refreshPickerBuffers() {
    const role = this.data.role === "passenger" ? "passenger" : "driver";
    const [thi, tmi] = quarterIndicesFromTime(this.data.time);
    this.setData({
      timeHourLabels: TIME_HOUR_LABELS.slice(),
      timeMinuteLabels: TIME_MINUTE_LABELS.slice(),
      timeMultiRange: [TIME_HOUR_LABELS.slice(), TIME_MINUTE_LABELS.slice()],
      timeMultiIndex: [thi, tmi],
      highwayFeeOptions: highwayFeeOptionsByRole(role).slice(),
      timeHourIndex: thi,
      timeMinuteIndex: tmi,
      timePillHour: TIME_HOUR_LABELS[thi],
      timePillMinute: TIME_MINUTE_LABELS[tmi]
    });
  },

  onReady() {
    this.refreshPickerBuffers();
  },

  tryRestoreDraft(direction) {
    const draft = publishDraft.loadDraft(direction);
    if (!draft) {
      return;
    }
    wx.showModal({
      title: "恢复草稿",
      content: "检测到上次未提交的填写内容，是否填入表单？",
      confirmText: "恢复",
      confirmColor: "#5B8DEF",
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        let fromText = "";
        let pickupPoint = "";
        let toText = "";
        if (typeof draft.from === "string" && draft.from.trim()) {
          fromText = draft.from;
          pickupPoint = typeof draft.pickup_point === "string" ? draft.pickup_point : "";
          toText = typeof draft.to === "string" ? draft.to : "";
        } else if (draft.fromIndex !== undefined || draft.toIndex !== undefined) {
          const fi = Number(draft.fromIndex);
          const ti = Number(draft.toIndex);
          if (!Number.isNaN(fi) && fi >= 0 && fi < LEGACY_PUBLISH_POINTS.length) {
            fromText = LEGACY_PUBLISH_POINTS[fi];
          }
          if (!Number.isNaN(ti) && ti >= 0 && ti < LEGACY_PUBLISH_POINTS.length) {
            toText = LEGACY_PUBLISH_POINTS[ti];
          }
        }
        const role = draft.role === "passenger" ? "passenger" : "driver";
        const feeOptions = highwayFeeOptionsByRole(role);
        let seatsLeft = Number(draft.seatsLeft);
        if (Number.isNaN(seatsLeft) || seatsLeft < 1) {
          seatsLeft = 1;
        }
        seatsLeft = normalizeSeats(seatsLeft, role);
        const feeRaw = normalizeHighwayFeeFromPriceNote(draft.price_note);
        const safeFeeIndex = feeRaw.highwayFeeIndex >= feeOptions.length ? 0 : feeRaw.highwayFeeIndex;
        const normTime = normalizeQuarterHourTime(typeof draft.time === "string" ? draft.time : "") || TIME_OPTIONS[0];
        const [thi, tmi] = quarterIndicesFromTime(normTime);
        const draftDateRaw = typeof draft.date === "string" ? draft.date.trim() : "";
        const draftDateOk = /^\d{4}-\d{2}-\d{2}$/.test(draftDateRaw);
        this.setData(
          {
            role,
            seatsLabel: role === "driver" ? "余座" : "人数",
            highwayFeeOptions: feeOptions.slice(),
            fromText,
            pickupPoint,
            toText,
            date: draftDateOk ? draftDateRaw : todayStr(),
            time: normTime,
            timeHourIndex: thi,
            timeMinuteIndex: tmi,
            timePillHour: TIME_HOUR_LABELS[thi],
            timePillMinute: TIME_MINUTE_LABELS[tmi],
            seatsLeft,
            carPlate: typeof draft.car_plate === "string" ? draft.car_plate : "",
            carModel: typeof draft.car_model === "string" ? draft.car_model : "",
            vehicleInfoText: typeof draft.vehicle_info_text === "string" ? draft.vehicle_info_text : "",
            vehiclePhotoLocalPath: "",
            luggageNote: typeof draft.luggage_note === "string" ? draft.luggage_note : "",
            expectedPrice: typeof draft.expected_price === "string" ? draft.expected_price : "",
            note: typeof draft.note === "string" ? draft.note : "",
            priceNote: feeOptions[safeFeeIndex],
            highwayFeeIndex: safeFeeIndex,
            fromLat: typeof draft.from_lat === "number" ? draft.from_lat : null,
            fromLng: typeof draft.from_lng === "number" ? draft.from_lng : null,
            pickupLat: typeof draft.pickup_lat === "number" ? draft.pickup_lat : null,
            pickupLng: typeof draft.pickup_lng === "number" ? draft.pickup_lng : null,
            toLat: typeof draft.to_lat === "number" ? draft.to_lat : null,
            toLng: typeof draft.to_lng === "number" ? draft.to_lng : null
          },
          () => {
            this.refreshPickerBuffers();
            this.updateSubmitState();
            publishDraft.clearDraft(direction);
            wx.showToast({ title: "已填入草稿", icon: "none" });
          }
        );
      }
    });
  },

  onUnload() {
    if (this._publishSucceeded) {
      return;
    }
    const {
      direction,
      role,
      fromText,
      pickupPoint,
      toText,
      date,
      time,
      seatsLeft,
      carPlate,
      carModel,
      luggageNote,
      expectedPrice,
      note,
      priceNote
    } = this.data;
    const fromTrim = typeof fromText === "string" ? fromText.trim() : "";
    const toTrim = typeof toText === "string" ? toText.trim() : "";
    const pickTrim = typeof pickupPoint === "string" ? pickupPoint.trim() : "";
    const noteTrim = typeof note === "string" ? note.trim() : "";
    const carPlateTrim = typeof carPlate === "string" ? carPlate.trim() : "";
    const carModelTrim = typeof carModel === "string" ? carModel.trim() : "";
    const vehicleInfoTrim = typeof this.data.vehicleInfoText === "string" ? this.data.vehicleInfoText.trim() : "";
    const luggageNoteTrim = typeof luggageNote === "string" ? luggageNote.trim() : "";
    const expectedPriceTrim = typeof expectedPrice === "string" ? expectedPrice.trim() : "";
    const priceTrim = typeof priceNote === "string" ? priceNote.trim() : "";
    const feeIsDefault = priceTrim === highwayFeeOptionsByRole(role)[0];
    const has =
      Boolean(fromTrim) ||
      Boolean(pickTrim) ||
      Boolean(toTrim) ||
      Boolean(carPlateTrim) ||
      Boolean(carModelTrim) ||
      Boolean(vehicleInfoTrim) ||
      Boolean(luggageNoteTrim) ||
      Boolean(expectedPriceTrim) ||
      Boolean(noteTrim) ||
      (!feeIsDefault && Boolean(priceTrim));
    if (!has) {
      return;
    }
    publishDraft.saveDraft(direction, {
      role,
      from: typeof fromText === "string" ? fromText : "",
      pickup_point: typeof pickupPoint === "string" ? pickupPoint : "",
      to: typeof toText === "string" ? toText : "",
      date: typeof date === "string" ? date : "",
      time: typeof time === "string" ? time : "",
      seatsLeft,
      car_plate: typeof carPlate === "string" ? carPlate : "",
      car_model: typeof carModel === "string" ? carModel : "",
      vehicle_info_text: typeof this.data.vehicleInfoText === "string" ? this.data.vehicleInfoText : "",
      luggage_note: typeof luggageNote === "string" ? luggageNote : "",
      expected_price: typeof expectedPrice === "string" ? expectedPrice : "",
      note: typeof note === "string" ? note : "",
      price_note: typeof priceNote === "string" ? priceNote : "",
      from_lat: this.data.fromLat,
      from_lng: this.data.fromLng,
      pickup_lat: this.data.pickupLat,
      pickup_lng: this.data.pickupLng,
      to_lat: this.data.toLat,
      to_lng: this.data.toLng
    });
  },

  applyRecentRoutesForDirection() {
    const { direction } = this.data;
    const rows = recentRoutes.listForDirection(direction);
    const recentRouteItems = Array.isArray(rows) ? rows : [];
    this.setData({ recentRouteItems });
  },

  onPickRecent(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const { recentRouteItems } = this.data;
    const item = recentRouteItems[idx];
    if (!item) {
      return;
    }
    this.setData(
      {
        fromText: item.from,
        pickupPoint: item.pickup_point || "",
        toText: item.to,
        fromLat: null,
        fromLng: null,
        pickupLat: null,
        pickupLng: null,
        toLat: null,
        toLng: null
      },
      () => this.updateSubmitState()
    );
  },

  onDeleteRecent(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const { recentRouteItems } = this.data;
    const item = recentRouteItems[idx];
    if (!item) {
      return;
    }
    recentRoutes.removeRoute({
      direction: item.direction,
      from: item.from,
      to: item.to,
      pickup_point: item.pickup_point
    });
    this.applyRecentRoutesForDirection();
    wx.showToast({ title: "已删除", icon: "none" });
  },

  /**
   * @param {"driver"|"passenger"} role
   */
  applyRole(role) {
    const seatsLabel = role === "driver" ? "余座" : "人数";
    const highwayFeeOptions = highwayFeeOptionsByRole(role);
    const currentTrim = String(this.data.priceNote || "").trim();
    const nextIndex = currentTrim && highwayFeeOptions.includes(currentTrim) ? highwayFeeOptions.indexOf(currentTrim) : 0;
    const patch = {
      role,
      seatsLabel,
      highwayFeeOptions: highwayFeeOptions.slice(),
      highwayFeeIndex: nextIndex,
      priceNote: highwayFeeOptions[nextIndex]
    };
    if (role === "passenger") {
      patch.vehiclePhotoLocalPath = "";
      patch.vehicleInfoText = "";
    }
    this.setData(patch, () => this.updateSubmitState());
  },

  onRoleTabTap(e) {
    const role = e.currentTarget.dataset.value;
    if (role !== "driver" && role !== "passenger") {
      return;
    }
    this.applyRole(role);
  },

  onFromTextInput(e) {
    this.setData({ fromText: e.detail.value, fromLat: null, fromLng: null }, () => this.updateSubmitState());
  },

  onPickupInput(e) {
    this.setData({ pickupPoint: e.detail.value, pickupLat: null, pickupLng: null }, () => this.updateSubmitState());
  },

  onToTextInput(e) {
    this.setData({ toText: e.detail.value, toLat: null, toLng: null }, () => this.updateSubmitState());
  },

  onDateChange(e) {
    const next = e && e.detail ? String(e.detail.value || "").trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) {
      return;
    }
    this.setData({ date: next }, () => this.updateSubmitState());
  },

  /**
   * @param {number} hi
   * @param {number} mi
   */
  applyTimeFromIndices(hi, mi) {
    const h = Math.max(0, Math.min(23, Math.floor(hi)));
    const m = Math.max(0, Math.min(3, Math.floor(mi)));
    const time = timeFromQuarterIndices(h, m);
    this.setData(
      {
        timeHourIndex: h,
        timeMinuteIndex: m,
        time,
        timePillHour: TIME_HOUR_LABELS[h],
        timePillMinute: TIME_MINUTE_LABELS[m]
      },
      () => this.updateSubmitState()
    );
  },

  onTimeMultiChange(e) {
    const v = e && e.detail && Array.isArray(e.detail.value) ? e.detail.value : [0, 0];
    const hi = Math.max(0, Math.min(23, Number(v[0]) || 0));
    const mi = Math.max(0, Math.min(3, Number(v[1]) || 0));
    this.setData({ timeMultiIndex: [hi, mi] });
    this.applyTimeFromIndices(hi, mi);
  },

  onSeatsInput(e) {
    const raw = e.detail.value;
    const n = raw === "" ? 1 : Number(raw);
    const seatsLeft = normalizeSeats(n, this.data.role);
    this.setData({ seatsLeft }, () => this.updateSubmitState());
  },

  onNoteInput(e) {
    this.setData({ note: e.detail.value }, () => this.updateSubmitState());
  },

  onCarPlateInput(e) {
    this.setData({ carPlate: String(e.detail.value || "") }, () => this.updateSubmitState());
  },

  onCarModelInput(e) {
    this.setData({ carModel: String(e.detail.value || "") }, () => this.updateSubmitState());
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
        this.setData({ vehiclePhotoLocalPath: p });
      },
      fail: () => wx.showToast({ title: "选择图片失败", icon: "none" })
    });
  },

  onClearVehiclePhoto() {
    this.setData({ vehiclePhotoLocalPath: "" });
  },

  onPreviewVehiclePhotoLocal() {
    const cur = String(this.data.vehiclePhotoLocalPath || "").trim();
    if (!cur) {
      return;
    }
    wx.previewImage({ urls: [cur], current: cur });
  },

  onLuggageNoteInput(e) {
    this.setData({ luggageNote: String(e.detail.value || "") }, () => this.updateSubmitState());
  },

  onExpectedPriceInput(e) {
    const v = String(e.detail.value || "").replace(/[^\d.]/g, "").slice(0, 12);
    this.setData({ expectedPrice: v }, () => this.updateSubmitState());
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
    this.setData({ highwayFeeIndex, priceNote }, () => this.updateSubmitState());
  },

  onPickFromMap() {
    this.pickLocationWithPermission("from");
  },

  onPickPickupMap() {
    this.pickLocationWithPermission("pickup");
  },

  onPickToMap() {
    this.pickLocationWithPermission("to");
  },

  ensureLocationPermission(cb) {
    if (typeof cb === "function") {
      cb();
    }
  },

  pickLocationWithPermission(target) {
    this.ensureLocationPermission(() => {
      this.doChooseLocation(target);
    });
  },

  doChooseLocation(target) {
    chooseLocationOnMap(this, target, () => this.updateSubmitState());
  },

  clearPoint(e) {
    const target = e.currentTarget.dataset.target;
    if (target === "from") {
      this.setData({ fromLat: null, fromLng: null }, () => this.updateSubmitState());
      return;
    }
    if (target === "pickup") {
      this.setData({ pickupLat: null, pickupLng: null }, () => this.updateSubmitState());
      return;
    }
    this.setData({ toLat: null, toLng: null }, () => this.updateSubmitState());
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

  updateSubmitState() {
    const v = validatePublishData(this.data);
    this.setData({ submitDisabled: !v.ok });
  },

  submit() {
    if (this.data.submitDisabled) {
      const v = validatePublishData(this.data);
      wx.showToast({ title: v.message || "请完善信息后重试", icon: "none" });
      return;
    }
    const {
      direction,
      role,
      fromText,
      pickupPoint,
      toText,
      date,
      time,
      seatsLeft,
      carPlate,
      carModel,
      luggageNote,
      expectedPrice,
      note,
      priceNote,
      fromLat,
      fromLng,
      pickupLat,
      pickupLng,
      toLat,
      toLng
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
    if (!Number.isFinite(Number(fromLat)) || !Number.isFinite(Number(fromLng))) {
      wx.showToast({ title: "请先地图选择出发地", icon: "none" });
      return;
    }
    if (!Number.isFinite(Number(toLat)) || !Number.isFinite(Number(toLng))) {
      wx.showToast({ title: "请先地图选择目的地", icon: "none" });
      return;
    }

    const departAt = `${date} ${time}`;
    if (!isFutureDepartAt(departAt)) {
      wx.showToast({ title: "出发时间须晚于当前至少 30 分钟", icon: "none" });
      return;
    }

    const vehicleLocal = role === "driver" ? String(this.data.vehiclePhotoLocalPath || "").trim() : "";

    if (role === "driver") {
      driverCertStore
        .isCurrentUserApproved()
        .then((approved) => {
          if (approved) {
            return true;
          }
          wx.showModal({
            title: "请先完成司机认证",
            content: "发布司机行程前需先通过司机认证审核。现在去认证？",
            confirmText: "去认证",
            success: (res) => {
              if (res.confirm) {
                wx.navigateTo({ url: "/pages/driver-verify/driver-verify" });
              }
            }
          });
          return false;
        })
        .then((pass) => {
          if (!pass) {
            return;
          }
          this.doSubmitAfterDriverCheck({
            direction,
            role,
            fromRes,
            pickRes,
            toRes,
            date,
            time,
            seatsLeft,
            carPlate,
            carModel,
            luggageNote,
            expectedPrice,
            note,
            priceNote,
            fromLat,
            fromLng,
            pickupLat,
            pickupLng,
            toLat,
            toLng,
            vehicleLocal
          });
        })
        .catch(() => wx.showToast({ title: "认证状态获取失败，请稍后重试", icon: "none" }));
      return;
    }
    this.doSubmitAfterDriverCheck({
      direction,
      role,
      fromRes,
      pickRes,
      toRes,
      date,
      time,
      seatsLeft,
      carPlate,
      carModel,
      luggageNote,
      expectedPrice,
      note,
      priceNote,
      fromLat,
      fromLng,
      pickupLat,
      pickupLng,
      toLat,
      toLng,
      vehicleLocal
    });
  },

  /**
   * @param {{
   * direction: string,
   * role: string,
   * fromRes: { value: string },
   * pickRes: { value: string },
   * toRes: { value: string },
   * date: string,
   * time: string,
   * seatsLeft: number,
   * carPlate: string,
   * carModel: string,
   * luggageNote: string,
   * expectedPrice: string,
   * note: string,
   * priceNote: string,
   * fromLat: number | null,
   * fromLng: number | null,
   * pickupLat: number | null,
   * pickupLng: number | null,
   * toLat: number | null,
   * toLng: number | null,
   * vehicleLocal: string
   * }} ctx
   */
  doSubmitAfterDriverCheck(ctx) {
    const {
      direction,
      role,
      fromRes,
      pickRes,
      toRes,
      date,
      time,
      seatsLeft,
      carPlate,
      carModel,
      luggageNote,
      expectedPrice,
      note,
      priceNote,
      fromLat,
      fromLng,
      pickupLat,
      pickupLng,
      toLat,
      toLng,
      vehicleLocal
    } = ctx;
    const departAt = `${date} ${time}`;

    /**
     * @param {string} vehiclePhotoFileId
     * @returns {Record<string, unknown>}
     */
    const buildPub = (vehiclePhotoFileId) => {
      /** @type {Record<string, unknown>} */
      const pub = {
        direction,
        role,
        from: fromRes.value,
        pickup_point: pickRes.value,
        to: toRes.value,
        depart_at: departAt,
        seats_left: normalizeSeats(seatsLeft, role),
        car_plate: String(carPlate || "").trim().slice(0, 20),
        car_model: String(carModel || "").trim().slice(0, 30),
        luggage_note: String(luggageNote || "").trim().slice(0, 40),
        expected_price: String(expectedPrice || "").trim().slice(0, 12),
        note: note.trim(),
        price_note: String(priceNote || "").trim()
      };
      if (fromLat != null && fromLng != null) {
        pub.from_lat = fromLat;
        pub.from_lng = fromLng;
      }
      if (pickupLat != null && pickupLng != null) {
        pub.pickup_lat = pickupLat;
        pub.pickup_lng = pickupLng;
      }
      if (toLat != null && toLng != null) {
        pub.to_lat = toLat;
        pub.to_lng = toLng;
      }
      const vit = String(this.data.vehicleInfoText || "").trim().slice(0, 200);
      if (vit) {
        pub.vehicle_info_text = vit;
      }
      const fid = String(vehiclePhotoFileId || "").trim();
      if (role === "driver" && fid.startsWith("cloud://")) {
        pub.vehicle_photo_file_id = fid;
      }
      return pub;
    };

    const saveDraftOnFail = () => {
      publishDraft.saveDraft(direction, {
        role,
        from: fromRes.value,
        pickup_point: pickRes.value,
        to: toRes.value,
        date,
        time,
        seatsLeft,
        car_plate: String(carPlate || ""),
        car_model: String(carModel || ""),
        vehicle_info_text: String(this.data.vehicleInfoText || ""),
        luggage_note: String(luggageNote || ""),
        expected_price: String(expectedPrice || ""),
        note,
        price_note: String(priceNote || "").trim(),
        from_lat: fromLat,
        from_lng: fromLng,
        pickup_lat: pickupLat,
        pickup_lng: pickupLng,
        to_lat: toLat,
        to_lng: toLng
      });
    };

    const doPublish = (vehiclePhotoFileId) =>
      rideService.publish(buildPub(vehiclePhotoFileId)).then(() => {
        this._publishSucceeded = true;
        publishDraft.clearDraft(direction);
        recentRoutes.recordRoute({
          direction,
          from: fromRes.value,
          to: toRes.value,
          pickup_point: pickRes.value
        });
        homeListCache.clear();
        messageCenter.pushMessage({
          title: "发布成功",
          body: `${fromRes.value} → ${toRes.value} · ${departAt}`
        });
        refreshMessageBadge();
        wx.showToast({ title: "发布成功", icon: "success" });
        requestPublisherSubscribe();
        this.setData({ vehiclePhotoLocalPath: "" });
        setTimeout(() => wx.navigateBack(), 400);
      });

    /** @type {Promise<void>} */
    let flow;
    if (vehicleLocal) {
      if (!wx.cloud || typeof wx.cloud.uploadFile !== "function") {
        flow = Promise.reject(new Error("no_cloud"));
      } else {
        const oid = rideService.ensureOpenId();
        flow = wx.cloud
          .uploadFile({
            cloudPath: `ride-vehicle/${oid}/${Date.now()}.jpg`,
            filePath: vehicleLocal
          })
          .then((up) => {
            const fileID = up && up.fileID ? String(up.fileID) : "";
            if (!fileID) {
              return Promise.reject(new Error("upload_bad"));
            }
            return doPublish(fileID);
          });
      }
    } else {
      flow = doPublish("");
    }

    this.setData({ loading: true });
    flow
      .catch((err) => {
        const code =
          err && typeof err === "object"
            ? String(err.message || err.errMsg || "")
            : String(err || "");
        if (code === "no_cloud") {
          wx.showToast({ title: "云能力不可用", icon: "none" });
          return;
        }
        if (code === "upload_bad") {
          wx.showToast({ title: "车辆图片上传失败", icon: "none" });
          return;
        }
        saveDraftOnFail();
        const hint =
          code && code !== "发布失败"
            ? code.length > 36
              ? `${code.slice(0, 36)}…`
              : code
            : "";
        wx.showToast({
          title: hint ? `失败：${hint}` : "发布失败，已保存草稿",
          icon: "none",
          duration: hint ? 3500 : 2000
        });
      })
      .finally(() => {
        this.setData({ loading: false });
      });
  }
});
