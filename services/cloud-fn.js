/**
 * 统一云函数调用（Promise，失败返回 { ok:false, message }）
 * @param {string} name
 * @param {Record<string, unknown>} [data]
 * @param {number} [timeout]
 * @returns {Promise<Record<string, unknown>>}
 */
function callFunction(name, data, timeout) {
  return new Promise((resolve) => {
    if (!wx.cloud || typeof wx.cloud.callFunction !== "function") {
      resolve({ ok: false, code: "CLOUD_UNAVAILABLE", message: "云能力不可用" });
      return;
    }
    const fnName = String(name || "").trim();
    if (!fnName) {
      resolve({ ok: false, code: "INVALID_FUNCTION_NAME", message: "云函数名称不能为空" });
      return;
    }
    wx.cloud.callFunction({
      name: fnName,
      data: data || {},
      timeout: Number(timeout) > 0 ? Number(timeout) : undefined,
      success: (res) => {
        const out = res && res.result && typeof res.result === "object" ? { ...res.result } : {};
        if (out.ok === true) {
          resolve(out);
          return;
        }
        resolve({
          ok: false,
          code: String(out.code || "FUNCTION_RESULT_INVALID"),
          message: String(out.message || "云函数返回异常"),
          ...out
        });
      },
      fail: (err) => {
        resolve({
          ok: false,
          code: String((err && err.errCode) || "CALL_FUNCTION_FAILED"),
          message: String((err && err.errMsg) || (err && err.message) || "调用失败")
        });
      }
    });
  });
}

module.exports = {
  callFunction
};
