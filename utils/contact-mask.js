/**
 * 联系方式脱敏展示（前端展示层，真实隐私需后端鉴权）
 */

/**
 * @param {string} phone
 * @returns {string}
 */
function maskPhone(phone) {
  const s = String(phone).replace(/\s/g, "");
  if (/^\d{11}$/.test(s)) {
    return `${s.slice(0, 3)}****${s.slice(7)}`;
  }
  if (s.length <= 4) {
    return "****";
  }
  return `${s.slice(0, 2)}****${s.slice(-2)}`;
}

/**
 * @param {string} wxid
 * @returns {string}
 */
function maskWechat(wxid) {
  const s = String(wxid);
  if (s.length <= 4) {
    return "****";
  }
  if (s.length <= 6) {
    return `${s.slice(0, 1)}***`;
  }
  return `${s.slice(0, 2)}****${s.slice(-2)}`;
}

/**
 * @param {'phone' | 'wechat' | string} contactType
 * @param {string} value
 * @returns {string}
 */
function maskContact(contactType, value) {
  if (contactType === "phone") {
    return maskPhone(value);
  }
  return maskWechat(value);
}

module.exports = {
  maskPhone,
  maskWechat,
  maskContact
};
