/**
 * 全局可配置项（环境 ID 仅在此处维护一份，避免多处修改不一致）
 *
 * 云数据库集合 student_cert_apps / user_reports / app_admins：
 * 已在当前云环境创建，安全规则为「客户端不可直连读写」，仅云函数访问。
 * 管理员初始化：上线前需在云控制台预先写入 app_admins（至少 1 个超级管理员）。
 */
const CLOUD_ENV_ID = "YOUR_CLOUD_ENV_ID";

/**
 * 订阅消息模板 ID（若使用 utils/subscribe-tmpl.js 可忽略此项）
 * @type {string[]}
 */
const SUBSCRIBE_TMPL_IDS = [];

module.exports = {
  CLOUD_ENV_ID,
  SUBSCRIBE_TMPL_IDS
};
