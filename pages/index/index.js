const rideService = require("../../services/rideService.js");
const homeListCache = require("../../utils/home-list-cache.js");
const prefsStore = require("../../services/prefs-store.js");
const { refreshMessageBadge } = require("../../utils/tabbar-badge.js");
const authStore = require("../../services/auth-store.js");

const PAGE_SIZE = 20;
const FAVORITES_SYNC_INTERVAL_MS = 60 * 1000;
const LIST_REFRESH_INTERVAL_MS = 15 * 1000;

const DIRECTION_TABS = [
  { label: "离校", value: "leave" },
  { label: "返校", value: "return" }
];

function calendarTodayStr() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * @param {string} isoDate YYYY-MM-DD
 * @param {number} days
 */
function addCalendarDays(isoDate, days) {
  const parts = isoDate.split("-").map(Number);
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + days);
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

/**
 * @param {Array<object>} full
 */
function firstPageFromFull(full) {
  const rides = full.slice(0, PAGE_SIZE);
  return {
    ridesFull: full,
    rides,
    listPage: 1,
    listHasMore: full.length > PAGE_SIZE
  };
}

/**
 * 映射为列表卡片展示数据
 * @param {object} r 行程原始对象
 */
function mapRideForCard(r, sortByDistance) {
  const trip = r.trip_status || "open";
  const statusTag = trip === "full" ? "已满员" : "";
  const pick = r.pickup_point && String(r.pickup_point).trim();
  const hasFromCoord = Number.isFinite(Number(r.from_lat)) && Number.isFinite(Number(r.from_lng));
  let distanceLine = "";
  if (sortByDistance) {
    const d = Number(r._distance_km);
    if (hasFromCoord && Number.isFinite(d) && d < Number.POSITIVE_INFINITY) {
      distanceLine = d < 1 ? `距你 ${(d * 1000).toFixed(0)}m` : `距你 ${d.toFixed(1)}km`;
    } else {
      distanceLine = "未标注坐标（已置后）";
    }
  }
  let roleExtraLine = "";
  if (r.role === "driver") {
    const parts = [];
    if (String(r.car_plate || "").trim()) parts.push(`车牌：${String(r.car_plate).trim()}`);
    if (String(r.car_model || "").trim()) parts.push(`车型：${String(r.car_model).trim()}`);
    roleExtraLine = parts.join("  ");
  } else {
    const parts = [];
    if (String(r.luggage_note || "").trim()) parts.push(`行李：${String(r.luggage_note).trim()}`);
    if (String(r.expected_price || "").trim()) parts.push(`期望：${String(r.expected_price).trim()}`);
    roleExtraLine = parts.join("  ");
  }
  return {
    id: r.id,
    rideNo: String(r.ride_no || ""),
    roleKind: r.role === "driver" ? "driver" : "passenger",
    roleText: r.role === "driver" ? "车找人" : "人找车",
    routeLine: `${r.from} → ${r.to}`,
    pickupLine: pick ? `上车点：${pick}` : "",
    departAt: r.depart_at,
    seatsMeta: r.role === "driver" ? "余座" : "人数",
    seatsValue: r.seats_left,
    noteLine: r.note && String(r.note).trim() ? r.note : "无",
    roleExtraLine,
    distanceLine,
    tripStatus: trip,
    dimmed: trip === "full",
    statusTag
  };
}

/**
 * @param {{ data: object }} page
 */
function buildFiltersSnapshot(page) {
  const { direction, filterFromText, filterToText, searchKeyword, filterDate, onlyWithSeats } = page.data;
  /** @type {Record<string, unknown>} */
  const snap = {
    direction,
    from: String(filterFromText || "").trim(),
    to: String(filterToText || "").trim(),
    keyword: String(searchKeyword || "").trim(),
    filterDate: String(filterDate || "").trim(),
    onlyWithSeats: Boolean(onlyWithSeats),
    excludeOpenIds: prefsStore.getBlacklist(),
    sortBy: page.data.sortByDistance ? "distance" : "time"
  };
  if (
    page.data.sortByDistance &&
    page.data.userLat != null &&
    page.data.userLng != null &&
    typeof page.data.userLat === "number" &&
    typeof page.data.userLng === "number" &&
    Number.isFinite(page.data.userLat) &&
    Number.isFinite(page.data.userLng)
  ) {
    snap.userLat = page.data.userLat;
    snap.userLng = page.data.userLng;
  }
  return snap;
}

/**
 * 地图页无需距离排序，但需要复用首页当前其它筛选条件。
 * @param {{ data: object }} page
 */
function buildMapFiltersSnapshot(page) {
  const snap = buildFiltersSnapshot(page);
  delete snap.sortBy;
  delete snap.userLat;
  delete snap.userLng;
  return snap;
}

/**
 * @param {{ data: object }} page
 */
function filtersKeyOf(page) {
  return JSON.stringify(buildFiltersSnapshot(page));
}

/** 与默认态对比：是否有任意筛选/搜索生效（用于按钮红点） */
function computeFilterActiveHint(data) {
  if (String(data.searchKeyword || "").trim()) {
    return true;
  }
  if (String(data.filterDate || "").trim()) {
    return true;
  }
  if (data.onlyWithSeats) {
    return true;
  }
  if (String(data.filterFromText || "").trim()) {
    return true;
  }
  if (String(data.filterToText || "").trim()) {
    return true;
  }
  if (data.sortByDistance) {
    return true;
  }
  return false;
}

/**
 * @param {Array<{id:string,departAt:string,statusTag:string,seatsValue:number|string}>} rides
 */
function ridesSignature(rides) {
  return (Array.isArray(rides) ? rides : [])
    .map((x) => `${x.id}|${x.departAt}|${x.statusTag}|${x.seatsValue}`)
    .join(";");
}

Page({
  data: {
    directionTabs: DIRECTION_TABS,
    direction: "leave",
    filterFromText: "",
    filterToText: "",
    searchKeyword: "",
    filterDate: "",
    minFilterDate: "",
    maxFilterDate: "",
    onlyWithSeats: false,
    sortByDistance: false,
    userLat: null,
    userLng: null,
    filterPanelOpen: false,
    filterActiveHint: false,
    rides: [],
    ridesFull: [],
    listPage: 1,
    listHasMore: false,
    loading: true,
    loadError: false
  },

  onUnload() {
    if (this._searchDebounceTimer) {
      clearTimeout(this._searchDebounceTimer);
    }
    if (this._filterLocTimer) {
      clearTimeout(this._filterLocTimer);
    }
  },

  onLoad() {
    const minFilterDate = calendarTodayStr();
    const maxFilterDate = addCalendarDays(minFilterDate, 730);
    this.setData({ minFilterDate, maxFilterDate });
    if (typeof wx.showShareMenu === "function") {
      wx.showShareMenu({
        menus: ["shareAppMessage"]
      });
    }
  },

  onShow() {
    const nowTs = Date.now();
    if (!this._lastFavoritesSyncAt || nowTs - this._lastFavoritesSyncAt > FAVORITES_SYNC_INTERVAL_MS) {
      this._lastFavoritesSyncAt = nowTs;
      prefsStore.syncFavoritesFromCloud().catch(() => {});
    }
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    if (!this._lastExpireStaleAt || nowTs - this._lastExpireStaleAt > 10 * 60 * 1000) {
      this._lastExpireStaleAt = nowTs;
      rideService.expireStaleRides();
    }
    refreshMessageBadge();
    const minFilterDate = calendarTodayStr();
    const maxFilterDate = addCalendarDays(minFilterDate, 730);
    const fd = String(this.data.filterDate || "").trim();
    const patch = { minFilterDate, maxFilterDate };
    if (fd && fd < minFilterDate) {
      patch.filterDate = "";
    }
    this.setData(patch, () => {
      this.syncFilterActiveHint();
      const hasList = Array.isArray(this.data.ridesFull) && this.data.ridesFull.length > 0;
      const shouldRefresh =
        !hasList || !this._lastListRefreshAt || nowTs - this._lastListRefreshAt > LIST_REFRESH_INTERVAL_MS;
      if (shouldRefresh) {
        this.loadList(false);
      }
    });
  },

  noop() {},

  /** 下拉刷新：重新拉取列表后结束刷新动画 */
  onPullDownRefresh() {
    this.loadList(true)
      .then(() => wx.stopPullDownRefresh())
      .catch(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    const { ridesFull, listPage, listHasMore, loading, loadError } = this.data;
    if (!listHasMore || loading || loadError) {
      return;
    }
    const next = listPage + 1;
    const end = next * PAGE_SIZE;
    const rides = ridesFull.slice(0, end);
    this.setData({
      listPage: next,
      rides,
      listHasMore: rides.length < ridesFull.length
    });
  },

  onRetryLoad() {
    this.loadList(true);
  },

  syncFilterActiveHint() {
    const hint = computeFilterActiveHint(this.data);
    if (hint !== this.data.filterActiveHint) {
      this.setData({ filterActiveHint: hint });
    }
  },

  onToggleFilterPanel() {
    const next = !this.data.filterPanelOpen;
    if (next) {
      const minFilterDate = calendarTodayStr();
      const maxFilterDate = addCalendarDays(minFilterDate, 730);
      this.setData({ filterPanelOpen: true, minFilterDate, maxFilterDate });
    } else {
      this.setData({ filterPanelOpen: false });
    }
  },

  closeFilterPanel() {
    this.setData({ filterPanelOpen: false });
  },

  /** 清空弹窗内全部筛选（不含离校/返校、排序方式） */
  onResetFilterConditions() {
    if (this._searchDebounceTimer) {
      clearTimeout(this._searchDebounceTimer);
      this._searchDebounceTimer = null;
    }
    this.setData(
      {
        searchKeyword: "",
        filterDate: "",
        filterFromText: "",
        filterToText: "",
        onlyWithSeats: false
      },
      () => {
        homeListCache.clear();
        this.syncFilterActiveHint();
        this.loadList(true);
        wx.showToast({ title: "已重置", icon: "none" });
      }
    );
  },

  openFilterPanel() {
    const minFilterDate = calendarTodayStr();
    const maxFilterDate = addCalendarDays(minFilterDate, 730);
    this.setData({ filterPanelOpen: true, minFilterDate, maxFilterDate });
  },

  onSearchInput(e) {
    const value = e.detail.value;
    this.setData({ searchKeyword: value }, () => this.syncFilterActiveHint());
    if (this._searchDebounceTimer) {
      clearTimeout(this._searchDebounceTimer);
    }
    this._searchDebounceTimer = setTimeout(() => {
      this.syncFilterActiveHint();
      this.loadList(false);
    }, 350);
  },

  onSearchConfirm() {
    this.syncFilterActiveHint();
    this.loadList(true);
  },

  onClearFilterDate() {
    this.setData({ filterDate: "" }, () => {
      this.syncFilterActiveHint();
      this.loadList(false);
    });
  },

  onFilterDateChange(e) {
    const v = e.detail.value ? String(e.detail.value) : "";
    this.setData({ filterDate: v }, () => {
      this.syncFilterActiveHint();
      this.loadList(false);
    });
  },

  onOnlySeatsChange(e) {
    this.setData({ onlyWithSeats: Boolean(e.detail.value) }, () => {
      this.syncFilterActiveHint();
      this.loadList(false);
    });
  },

  onDirectionTap(e) {
    const value = e.currentTarget.dataset.value;
    this.setData({ direction: value }, () => this.loadList(false));
  },

  onSortByTime() {
    if (!this.data.sortByDistance) {
      return;
    }
    this.setData({ sortByDistance: false, userLat: null, userLng: null }, () => {
      homeListCache.clear();
      this.loadList(true);
    });
  },

  onSortByDistance() {
    const applySortByDistance = (lat, lng) => {
      this.setData(
        {
          sortByDistance: true,
          userLat: Number(lat),
          userLng: Number(lng)
        },
        () => {
          homeListCache.clear();
          this.loadList(true);
        }
      );
    };
    wx.getFuzzyLocation({
      type: "gcj02",
      success: (res) => {
        if (Number.isFinite(Number(res.latitude)) && Number.isFinite(Number(res.longitude))) {
          applySortByDistance(res.latitude, res.longitude);
          return;
        }
        wx.showToast({ title: "未获取到定位信息", icon: "none" });
      },
      fail: () => {
        wx.showModal({
          title: "需要定位权限",
          content: "按距离排序需要开启模糊定位权限，是否前往设置开启？",
          confirmText: "去设置",
          confirmColor: "#5B8DEF",
          success: (modalRes) => {
            if (!modalRes.confirm) {
              return;
            }
            wx.openSetting({
              success: () => {
                wx.showToast({ title: "已打开设置", icon: "none" });
              },
              fail: () => {
                wx.showToast({ title: "无法打开设置，请稍后重试", icon: "none" });
              }
            });
          }
        });
      }
    });
  },

  scheduleLocationFilterReload() {
    if (this._filterLocTimer) {
      clearTimeout(this._filterLocTimer);
    }
    this._filterLocTimer = setTimeout(() => {
      this.loadList(false);
    }, 350);
  },

  onFilterFromInput(e) {
    this.setData({ filterFromText: e.detail.value }, () => {
      this.syncFilterActiveHint();
      this.scheduleLocationFilterReload();
    });
  },

  onFilterToInput(e) {
    this.setData({ filterToText: e.detail.value }, () => {
      this.syncFilterActiveHint();
      this.scheduleLocationFilterReload();
    });
  },

  chooseFilterLocation(target) {
    wx.showLoading({ title: "加载地图…", mask: true });
    const openPicker = (opts) =>
      wx.chooseLocation({
        ...opts,
        success: (res) => {
          if (!res || typeof res !== "object") {
            wx.showToast({ title: "地图返回异常，请重试", icon: "none" });
            return;
          }
          const keyword = String(res.name || res.address || "").trim();
          if (!keyword) {
            return;
          }
          if (target === "from") {
            this.setData({ filterFromText: keyword }, () => {
              this.syncFilterActiveHint();
              this.loadList(true);
            });
            return;
          }
          this.setData({ filterToText: keyword }, () => {
            this.syncFilterActiveHint();
            this.loadList(true);
          });
        },
        fail: (err) => {
          const msg = err && err.errMsg ? String(err.errMsg) : "";
          if (msg.includes("cancel")) {
            wx.showToast({ title: "已取消", icon: "none" });
            return;
          }
          wx.showToast({ title: "地图加载失败，请重试", icon: "none" });
        },
        complete: () => wx.hideLoading()
      });

    wx.getFuzzyLocation({
      type: "gcj02",
      success: (loc) => {
        if (!Number.isFinite(Number(loc.latitude)) || !Number.isFinite(Number(loc.longitude))) {
          openPicker({});
          return;
        }
        openPicker({
          latitude: Number(loc.latitude),
          longitude: Number(loc.longitude),
          scale: 16
        });
      },
      fail: () => openPicker({})
    });
  },

  onPickFilterFromMap() {
    this.chooseFilterLocation("from");
  },

  onPickFilterToMap() {
    this.chooseFilterLocation("to");
  },

  goPublish() {
    const { direction } = this.data;
    const targetUrl = `/pages/publish/publish?direction=${encodeURIComponent(direction)}`;
    const ok = authStore.ensureLogin({
      reason: "发布行程需要先登录",
      redirectUrl: targetUrl
    });
    if (!ok) {
      return;
    }
    wx.navigateTo({ url: targetUrl });
  },

  goMapView() {
    const { direction } = this.data;
    const filters = encodeURIComponent(JSON.stringify(buildMapFiltersSnapshot(this)));
    const targetUrl = `/pages/map/map?direction=${encodeURIComponent(direction)}&filters=${filters}`;
    const ok = authStore.ensureLogin({
      reason: "地图查看需要先登录",
      redirectUrl: targetUrl
    });
    if (!ok) {
      return;
    }
    wx.navigateTo({ url: targetUrl });
  },

  onRideSelect(e) {
    const id = e.detail.id;
    const targetUrl = `/pages/detail/detail?id=${encodeURIComponent(String(id || ""))}`;
    const ok = authStore.ensureLogin({
      reason: "查看行程详情需要先登录",
      redirectUrl: targetUrl
    });
    if (!ok) {
      return;
    }
    wx.navigateTo({ url: targetUrl });
  },

  onShareAppMessage() {
    return {
      title: "校园顺风车 · 拼车平台",
      path: "/pages/index/index"
    };
  },

  /**
   * @param {boolean} skipCache 为 true 时跳过短时缓存（如下拉刷新、搜索确认）
   */
  loadList(skipCache) {
    const reqToken = Date.now();
    this._loadListToken = reqToken;
    const key = filtersKeyOf(this);
    if (!skipCache) {
      const cached = homeListCache.read(key);
      if (cached) {
        const page = firstPageFromFull(cached);
        if (this._loadListToken !== reqToken) {
          return Promise.resolve();
        }
        const nextSig = ridesSignature(page.rides);
        const shouldUpdate =
          nextSig !== this._ridesSig ||
          Number(this.data.listPage || 1) !== Number(page.listPage || 1) ||
          Boolean(this.data.listHasMore) !== Boolean(page.listHasMore) ||
          Boolean(this.data.loading) !== false ||
          Boolean(this.data.loadError) !== false;
        this._ridesSig = nextSig;
        if (shouldUpdate) {
          this.setData({
            ...page,
            loading: false,
            loadError: false
          });
        }
        return Promise.resolve();
      }
    }

    this.setData({ loading: true, loadError: false });
    return new Promise((resolve, reject) => {
      rideService.init();
      const filters = buildFiltersSnapshot(this);
      rideService
        .listForHome(filters)
        .then((rows) => {
          if (this._loadListToken !== reqToken) {
            resolve();
            return;
          }
          const full = (rows || []).map((r) => mapRideForCard(r, this.data.sortByDistance));
          homeListCache.write(key, full);
          const page = firstPageFromFull(full);
          const nextSig = ridesSignature(page.rides);
          const shouldUpdate =
            nextSig !== this._ridesSig ||
            Number(this.data.listPage || 1) !== Number(page.listPage || 1) ||
            Boolean(this.data.listHasMore) !== Boolean(page.listHasMore) ||
            Boolean(this.data.loading) !== false ||
            Boolean(this.data.loadError) !== false;
          this._ridesSig = nextSig;
          if (shouldUpdate) {
            this.setData({
              ...page,
              loading: false,
              loadError: false
            });
          }
          this._lastListRefreshAt = Date.now();
          resolve();
        })
        .catch((err) => {
          if (this._loadListToken !== reqToken) {
            resolve();
            return;
          }
          this.setData({ loading: false, loadError: true });
          this._lastListRefreshAt = Date.now();
          reject(err);
        });
    });
  }
});
