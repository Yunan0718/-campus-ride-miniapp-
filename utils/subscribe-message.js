const { TMPL_NEW_APPLY, TMPL_APPLY_RESULT, TMPL_DEPART_SOON } = require("./subscribe-tmpl.js");

/**
 * 过滤空模板 ID；微信单次 requestSubscribeMessage 最多 3 个 tmplId。
 * @param {string[]} ids
 * @returns {string[]}
 */
function normalizeTmplIds(ids) {
  const list = Array.isArray(ids) ? ids : [];
  const out = list.map((x) => String(x || "").trim()).filter((x) => x.length > 0);
  return out.slice(0, 3);
}

/**
 * 申请者：申请结果 + 临近出发（在打开申请面板前调用，便于服务端可发订阅消息）。
 * @returns {Promise<void>}
 */
function requestApplicantSubscribe() {
  const tmplIds = normalizeTmplIds([TMPL_APPLY_RESULT, TMPL_DEPART_SOON]);
  if (tmplIds.length === 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    wx.requestSubscribeMessage({
      tmplIds,
      success: () => resolve(),
      fail: () => resolve(),
      complete: () => resolve()
    });
  });
}

/**
 * 发布者：新申请 + 临近出发（处理申请页、发布成功等场景）。
 * @returns {Promise<void>}
 */
function requestPublisherSubscribe() {
  const tmplIds = normalizeTmplIds([TMPL_NEW_APPLY, TMPL_DEPART_SOON]);
  if (tmplIds.length === 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    wx.requestSubscribeMessage({
      tmplIds,
      success: () => resolve(),
      fail: () => resolve(),
      complete: () => resolve()
    });
  });
}

module.exports = {
  requestApplicantSubscribe,
  requestPublisherSubscribe
};
