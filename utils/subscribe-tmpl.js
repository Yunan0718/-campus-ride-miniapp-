const { SUBSCRIBE_TMPL_IDS } = require("./config.js");

/**
 * 微信订阅消息模板 ID（与公众平台「订阅消息」中创建的模板一致）。
 * 创建三类模板后，将对应模板 ID 填入下方字符串（可留空则仅站内通知，不推送微信）。
 *
 * 模板内容示例（字段名需与你在公众平台选用的关键词一致，并在云函数 subscribeNotify 中同步映射）：
 * 1. 新申请通知（发给发布者）：行程摘要、出发时间、申请人数等
 * 2. 申请结果通知（发给申请者）：处理结果、行程、时间等
 * 3. 临近出发提醒（发给发布者与已通过申请的乘客）：行程、出发时间、提醒语等
 */

/** @type {string} 新申请 → 通知发布者 */
const TMPL_NEW_APPLY = String((Array.isArray(SUBSCRIBE_TMPL_IDS) && SUBSCRIBE_TMPL_IDS[0]) || "").trim();

/** @type {string} 同意/拒绝 → 通知申请者 */
const TMPL_APPLY_RESULT = String((Array.isArray(SUBSCRIBE_TMPL_IDS) && SUBSCRIBE_TMPL_IDS[1]) || "").trim();

/** @type {string} 临近出发 → 通知相关用户 */
const TMPL_DEPART_SOON = String((Array.isArray(SUBSCRIBE_TMPL_IDS) && SUBSCRIBE_TMPL_IDS[2]) || "").trim();

module.exports = {
  TMPL_NEW_APPLY,
  TMPL_APPLY_RESULT,
  TMPL_DEPART_SOON
};
