const authStore = require("./auth-store.js");
const { callFunction } = require("./cloud-fn.js");

const COLLECTION_CONV = "chat_conversations";
const COLLECTION_MSG = "chat_messages";

/** 云函数拉取会话列表超时（毫秒） */
const CF_CONV_TIMEOUT_MS = 20000;
/** 聊天发送/建会话云函数超时（毫秒） */
const CF_CHAT_TIMEOUT_MS = 15000;

function db() {
  if (!wx.cloud || typeof wx.cloud.database !== "function") {
    return null;
  }
  return wx.cloud.database();
}

/**
 * @param {() => Promise<Array<object>>} fetcher
 * @param {(rows: Array<object>) => void} onChange
 * @param {(err: unknown) => void} [onError]
 * @param {number} [intervalMs]
 */
function createPollingWatcher(fetcher, onChange, onError, intervalMs) {
  let closed = false;
  let timer = null;
  let inFlight = false;
  let lastSignature = "";
  let failCount = 0;
  const pollGap = Math.max(800, Number(intervalMs) || 2500);

  function close() {
    closed = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function schedule(delay) {
    if (closed) return;
    const d = Math.max(600, Number(delay) || pollGap);
    const jitter = Math.floor(Math.random() * 320);
    timer = setTimeout(run, d + jitter);
  }

  function signatureOf(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
      return "[]";
    }
    return rows
      .map((x) => `${String(x && (x._id || x.id || ""))}:${Number(x && (x.updatedAt || x.createdAt || x.lastAt || 0))}`)
      .join("|");
  }

  function run() {
    if (closed || inFlight) {
      schedule(pollGap);
      return;
    }
    inFlight = true;
    fetcher()
      .then((rows) => {
        if (closed) return;
        failCount = 0;
        const list = Array.isArray(rows) ? rows : [];
        const sign = signatureOf(list);
        if (sign !== lastSignature) {
          lastSignature = sign;
          onChange(list);
        }
      })
      .catch((err) => {
        if (!closed && onError) onError(err);
        failCount = Math.min(6, failCount + 1);
      })
      .finally(() => {
        inFlight = false;
        const nextGap = failCount ? Math.min(30000, pollGap * Math.pow(2, failCount)) : pollGap;
        schedule(nextGap);
      });
  }

  run();
  return { close };
}

function myOpenid() {
  return String(authStore.getOpenid() || "").trim();
}

/**
 * @param {unknown} err
 */
function watchErrorMessage(err) {
  if (!err) return "";
  if (typeof err === "string") return err;
  if (typeof err === "object" && err.errMsg) {
    return String(err.errMsg);
  }
  if (typeof err === "object" && err.message) {
    return String(err.message);
  }
  return String(err);
}

/**
 * 合并 err 上常见字段，便于匹配微信中英文报错。
 * @param {unknown} err
 */
function watchErrorFullText(err) {
  const parts = [watchErrorMessage(err)];
  if (err && typeof err === "object") {
    if (err.errMsg) parts.push(String(err.errMsg));
    if (err.message) parts.push(String(err.message));
    if (err.errCode != null) parts.push(String(err.errCode));
  }
  try {
    if (err && typeof err === "object") {
      parts.push(JSON.stringify(err));
    }
  } catch {
    /* ignore */
  }
  return parts.join(" ");
}

/**
 * 轮询会话列表时的瞬时失败（网络、超时、权限抖动、云函数未部署等），不应打断用户。
 * @param {unknown} err
 */
function isIgnorableWatchError(err) {
  const raw = watchErrorFullText(err);
  const msg = raw.toLowerCase();
  if (!msg.trim()) return false;
  if (raw.includes("超时")) return true;
  if (raw.includes("权限") || raw.includes("permission")) return true;
  if (raw.includes("database permission") || raw.includes("permission denied")) return true;
  if (msg.includes("function_not_found") || msg.includes("functionname parameter could not be found")) return true;
  if (msg.includes("cloud.callfunction:fail")) return true;
  return (
    msg.includes("current state (closed)") ||
    msg.includes("initwatchfail") ||
    msg.includes("websocket not connected") ||
    msg.includes("oncancellederror") ||
    msg.includes("wacloud.js") ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("deadline") ||
    msg.includes("econnreset") ||
    msg.includes("socket hang up") ||
    msg.includes("network error") ||
    msg.includes("request:fail")
  );
}

/**
 * @param {{ close?: () => void } | null | undefined} watcher
 */
function safeCloseWatcher(watcher) {
  if (!watcher || typeof watcher.close !== "function") {
    return;
  }
  try {
    watcher.close();
  } catch {
    // ignore close race
  }
}

/**
 * @param {string} rideId
 * @param {string} otherOpenid
 */
function convIdOf(rideId, otherOpenid) {
  const me = myOpenid();
  const other = String(otherOpenid || "").trim();
  const rid = String(rideId || "").trim();
  if (!me || !other || !rid) return "";
  const a = me < other ? me : other;
  const b = me < other ? other : me;
  return `conv__${rid}__${a}__${b}`;
}

/**
 * 监听我的会话列表（需要 chat_conversations 集合读权限）
 * @param {(rows: Array<object>) => void} onChange
 * @param {(err: unknown) => void} onError
 */
function fetchConversationsClientFallback(database, me) {
  const my = String(me || "").trim();
  if (!my) {
    return Promise.resolve([]);
  }
  return database
    .collection(COLLECTION_CONV)
    .where({})
    .orderBy("updatedAt", "desc")
    .limit(120)
    .get()
    .then((res) => {
      const rows = res && Array.isArray(res.data) ? res.data : [];
      return rows.filter((row) => {
        const participants = Array.isArray(row && row.participants) ? row.participants : [];
        return participants.some((x) => String(x) === my);
      });
    });
}

function watchMyConversations(onChange, onError) {
  const database = db();
  const me = myOpenid();
  if (!database || !me) {
    if (onError) onError(new Error("未登录或云开发未初始化"));
    return null;
  }
  return createPollingWatcher(
    () => {
      if (!wx.cloud || typeof wx.cloud.callFunction !== "function") {
        return fetchConversationsClientFallback(database, me);
      }
      return wx.cloud
        .callFunction({
          name: "chatConversationsMine",
          data: {},
          timeout: CF_CONV_TIMEOUT_MS
        })
        .then((res) => {
          const out = res && res.result ? res.result : {};
          if (out.ok && Array.isArray(out.list)) {
            return out.list;
          }
          return fetchConversationsClientFallback(database, me);
        })
        .catch(() => fetchConversationsClientFallback(database, me));
    },
    onChange,
    onError,
    3600
  );
}

/**
 * 监听某个会话消息（需要 chat_messages 集合读权限）
 * @param {string} convId
 * @param {(rows: Array<object>) => void} onChange
 * @param {(err: unknown) => void} onError
 */
function watchMessages(convId, onChange, onError) {
  const database = db();
  const id = String(convId || "").trim();
  if (!database || !id) {
    if (onError) onError(new Error("缺少会话"));
    return null;
  }
  return createPollingWatcher(
    () =>
      database
        .collection(COLLECTION_MSG)
        .where({ convId: id })
        .orderBy("createdAt", "desc")
        .limit(120)
        .get()
        .then((res) => {
          const rows = res && Array.isArray(res.data) ? res.data : [];
          return rows.slice().reverse();
        }),
    onChange,
    onError,
    2000
  );
}

/**
 * 发送消息（使用云函数，避免客户端直写权限问题）
 * @param {{ rideId: string, toOpenid: string, text: string }} payload
 */
function sendMessage(payload) {
  const rideId = String(payload && payload.rideId ? payload.rideId : "").trim();
  const toOpenid = String(payload && payload.toOpenid ? payload.toOpenid : "").trim();
  const text = String(payload && payload.text ? payload.text : "").trim();
  return callFunction(
    "chatSend",
    {
      rideId,
      toOpenid,
      text
    },
    CF_CHAT_TIMEOUT_MS
  ).then((out) => {
    if (out && out.ok === true) {
      return out;
    }
    return Promise.reject(new Error(String((out && out.message) || "发送失败")));
  });
}

/**
 * 仅确保会话存在（不发送消息）
 * @param {{ rideId: string, toOpenid: string }} payload
 */
function ensureConversation(payload) {
  const rideId = String(payload && payload.rideId ? payload.rideId : "").trim();
  const toOpenid = String(payload && payload.toOpenid ? payload.toOpenid : "").trim();
  return callFunction(
    "chatEnsureConversation",
    {
      rideId,
      toOpenid
    },
    CF_CHAT_TIMEOUT_MS
  ).then((out) => {
    if (out && out.ok === true) {
      return out;
    }
    return Promise.reject(new Error(String((out && out.message) || "会话创建失败")));
  });
}

module.exports = {
  COLLECTION_CONV,
  COLLECTION_MSG,
  convIdOf,
  watchMyConversations,
  watchMessages,
  sendMessage,
  ensureConversation,
  safeCloseWatcher,
  isIgnorableWatchError
};

