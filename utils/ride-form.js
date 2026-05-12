/**
 * 发布/编辑行程公用工具
 * 抽取自 publish.js 与 edit-ride.js 的重叠逻辑
 */

const HIGHWAY_FEE_OPTIONS_DRIVER = ["不承担高速费", "需承担高速费"];
const HIGHWAY_FEE_OPTIONS_PASSENGER = ["不承担高速费", "愿承担高速费"];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function todayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function buildQuarterHourOptions() {
  const out = [];
  for (let h = 0; h < 24; h += 1) {
    [0, 15, 30, 45].forEach((m) => out.push(`${pad2(h)}:${pad2(m)}`));
  }
  return out;
}

const TIME_OPTIONS = buildQuarterHourOptions();
const TIME_HOUR_LABELS = Array.from({ length: 24 }, (_, i) => pad2(i));
const TIME_MINUTE_LABELS = ["00", "15", "30", "45"];

function highwayFeeOptionsByRole(role) {
  return role === "passenger" ? HIGHWAY_FEE_OPTIONS_PASSENGER : HIGHWAY_FEE_OPTIONS_DRIVER;
}

function normalizeHighwayFeeFromPriceNote(raw) {
  const s = String(raw || "").trim();
  const options = highwayFeeOptionsByRole("driver");
  if (!s) {
    return { highwayFeeIndex: 0, priceNote: options[0] };
  }
  const noBear = s.includes("不承担") || s.includes("不分担");
  if (noBear) {
    return { highwayFeeIndex: 0, priceNote: options[0] };
  }
  const share =
    s.includes("协商") || s.includes("均摊") || s.includes("承担") || s.includes("分摊") || s.includes("愿") || s.includes("需");
  const idx = share ? 1 : 0;
  return { highwayFeeIndex: idx, priceNote: options[idx] };
}

/**
 * 将任意时间字符串归一到最近的 15 分钟刻度。
 * mm > 52 时进到下一小时整点，23 点之后进到次日 00:00。
 */
function normalizeQuarterHourTime(raw) {
  const s = String(raw || "").trim();
  const m = s.match(/^(\d{1,2}):(\d{1,2})$/);
  if (!m) {
    return "";
  }
  let h = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(mm) || h < 0 || h > 23 || mm < 0 || mm > 59) {
    return "";
  }
  let q = 0;
  if (mm <= 7) q = 0;
  else if (mm <= 22) q = 15;
  else if (mm <= 37) q = 30;
  else if (mm <= 52) q = 45;
  else {
    h += 1;
    if (h >= 24) h = 0;
    q = 0;
  }
  return `${pad2(h)}:${pad2(q)}`;
}

function quarterIndicesFromTime(raw) {
  const s = normalizeQuarterHourTime(String(raw || "")) || `${TIME_HOUR_LABELS[0]}:${TIME_MINUTE_LABELS[0]}`;
  const m = s.match(/^(\d{2}):(\d{2})$/);
  if (!m) {
    return [0, 0];
  }
  let hi = TIME_HOUR_LABELS.indexOf(m[1]);
  let mi = TIME_MINUTE_LABELS.indexOf(m[2]);
  if (hi < 0) hi = 0;
  if (mi < 0) mi = 0;
  return [hi, mi];
}

function timeFromQuarterIndices(hi, mi) {
  const h = TIME_HOUR_LABELS[Math.max(0, Math.min(23, Math.floor(hi)))] || TIME_HOUR_LABELS[0];
  const mm = TIME_MINUTE_LABELS[Math.max(0, Math.min(3, Math.floor(mi)))] || TIME_MINUTE_LABELS[0];
  return `${h}:${mm}`;
}

/**
 * 拆分 depart_at 为 date + time
 */
function splitDepartAt(departAt) {
  const s = String(departAt || "").trim();
  const m = s.match(/^(\d{4}-\d{1,2}-\d{1,2})\s+(\d{2}:\d{2})/);
  if (m) {
    return { date: m[1], time: m[2] };
  }
  return { date: "", time: "" };
}

/**
 * 通用地图选点流程
 * @param {object} ctx 页面 this 上下文
 * @param {"from"|"pickup"|"to"} target
 * @param {() => void} [onDone] 选点成功后的回调
 */
function chooseLocationOnMap(ctx, target, onDone) {
  wx.showLoading({ title: "加载地图…", mask: true });
  const openPicker = (opts) => {
    const base = opts && typeof opts === "object" ? opts : {};
    wx.chooseLocation(
      Object.assign({}, base, {
        success: (res) => {
          if (!res || typeof res !== "object") {
            wx.showToast({ title: "地图返回异常，请重试", icon: "none" });
            return;
          }
          if (!Number.isFinite(Number(res.latitude)) || !Number.isFinite(Number(res.longitude))) {
            wx.showToast({ title: "未获取到坐标", icon: "none" });
            return;
          }
          const name = res.name || res.address || "";
          const patch = {};
          if (target === "from") {
            patch.fromText = name || ctx.data.fromText;
            patch.fromLat = res.latitude;
            patch.fromLng = res.longitude;
          } else if (target === "pickup") {
            patch.pickupPoint = name || ctx.data.pickupPoint;
            patch.pickupLat = res.latitude;
            patch.pickupLng = res.longitude;
          } else {
            patch.toText = name || ctx.data.toText;
            patch.toLat = res.latitude;
            patch.toLng = res.longitude;
          }
          ctx.setData(patch, () => {
            if (typeof onDone === "function") onDone();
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
      })
    );
  };

  wx.getFuzzyLocation({
    type: "gcj02",
    success: (res) => {
      if (!Number.isFinite(Number(res.latitude)) || !Number.isFinite(Number(res.longitude))) {
        openPicker({});
        return;
      }
      openPicker({
        latitude: Number(res.latitude),
        longitude: Number(res.longitude),
        scale: 16
      });
    },
    fail: () => openPicker({})
  });
}

module.exports = {
  HIGHWAY_FEE_OPTIONS_DRIVER,
  HIGHWAY_FEE_OPTIONS_PASSENGER,
  TIME_OPTIONS,
  TIME_HOUR_LABELS,
  TIME_MINUTE_LABELS,
  todayStr,
  pad2,
  highwayFeeOptionsByRole,
  normalizeHighwayFeeFromPriceNote,
  normalizeQuarterHourTime,
  quarterIndicesFromTime,
  timeFromQuarterIndices,
  splitDepartAt,
  chooseLocationOnMap
};
