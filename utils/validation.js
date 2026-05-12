/** 出发地/目的地/上车点等单行说明上限 */
const ROUTE_TEXT_MAX = 60;

function isPhone(value) {
  return /^1\d{10}$/.test(value);
}

/**
 * 必填行程地点文案
 * @param {string} raw
 * @param {string} fieldLabel 如「出发地」
 * @returns {{ ok: true, value: string } | { ok: false, value: string, message: string }}
 */
function validateRequiredRouteText(raw, fieldLabel) {
  const s = String(raw ?? "").trim();
  if (!s) {
    return { ok: false, value: "", message: `请填写${fieldLabel}` };
  }
  if (s.length > ROUTE_TEXT_MAX) {
    return { ok: false, value: "", message: `${fieldLabel}不超过${ROUTE_TEXT_MAX}个字` };
  }
  return { ok: true, value: s, message: "" };
}

/**
 * 选填（上车点等）
 * @param {string} raw
 * @param {string} fieldLabel
 */
function validateOptionalRouteText(raw, fieldLabel) {
  const s = String(raw ?? "").trim();
  if (!s) {
    return { ok: true, value: "", message: "" };
  }
  if (s.length > ROUTE_TEXT_MAX) {
    return { ok: false, value: "", message: `${fieldLabel}不超过${ROUTE_TEXT_MAX}个字` };
  }
  return { ok: true, value: s, message: "" };
}

/**
 * @param {string} value
 * @returns {{ ok: true, contactType: 'phone' | 'wechat', contactValue: string } | { ok: false, message: string }}
 */
function validateContact(value) {
  const trimmed = String(value).trim();
  if (!trimmed) {
    return { ok: false, message: "请输入联系方式" };
  }
  if (isPhone(trimmed)) {
    return { ok: true, contactType: "phone", contactValue: trimmed };
  }
  if (trimmed.length >= 2 && trimmed.length <= 32) {
    return { ok: true, contactType: "wechat", contactValue: trimmed };
  }
  return { ok: false, message: "微信号长度需在 2-32 位" };
}

/**
 * @param {number} n
 * @param {string} role
 */
function normalizeSeats(n, role) {
  const num = Number.isFinite(n) ? Math.floor(n) : 1;
  const max = role === "driver" ? 6 : 4;
  return Math.max(1, Math.min(max, num));
}

/** 最早可预约出发时间：当前时间 + 30 分钟（预留准备时间） */
const MIN_LEAD_MINUTES = 30;

function departAtToMs(departAtStr) {
  return Date.parse(String(departAtStr).replace(/-/g, "/"));
}

/**
 * 出发时间是否允许发布：须严格晚于「当前时间 + 30 分钟」
 * @param {string} departAtStr YYYY-MM-DD HH:mm
 */
function isDepartAtAllowed(departAtStr) {
  const t = departAtToMs(departAtStr);
  if (Number.isNaN(t)) return false;
  const minTs = Date.now() + MIN_LEAD_MINUTES * 60 * 1000;
  return t > minTs;
}

/**
 * @deprecated 请优先使用 isDepartAtAllowed（含 30 分钟缓冲）
 */
function isFutureDepartAt(departAtStr) {
  return isDepartAtAllowed(departAtStr);
}

module.exports = {
  validateContact,
  normalizeSeats,
  isDepartAtAllowed,
  isFutureDepartAt,
  MIN_LEAD_MINUTES,
  departAtToMs,
  ROUTE_TEXT_MAX,
  validateRequiredRouteText,
  validateOptionalRouteText
};
