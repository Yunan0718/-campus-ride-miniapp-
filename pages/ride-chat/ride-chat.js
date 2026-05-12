const rideService = require("../../services/rideService.js");
const cloudChat = require("../../services/cloud-chat.js");
const authStore = require("../../services/auth-store.js");
const chatReadStore = require("../../services/chat-read-store.js");
const { refreshMessageBadge } = require("../../utils/tabbar-badge.js");

/**
 * @param {number} t
 */
function timeText(t) {
  const d = new Date(t);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * @param {Array<{id:string,text:string,timeText:string,mine:boolean,sending?:boolean,failed?:boolean}>} list
 * @param {{id:string,text:string,timeText:string,mine:boolean,sending?:boolean,failed?:boolean}} row
 */
function upsertMessage(list, row) {
  const rows = Array.isArray(list) ? list.slice() : [];
  const idx = rows.findIndex((x) => String(x.id) === String(row.id));
  if (idx >= 0) {
    rows[idx] = { ...rows[idx], ...row };
    return rows;
  }
  rows.push(row);
  return rows;
}

/**
 * @param {Array<{id:string,text:string,timeText:string,mine:boolean,sending?:boolean,failed?:boolean}>} list
 * @param {string} id
 */
function findMessageById(list, id) {
  const sid = String(id || "");
  if (!sid || !Array.isArray(list)) {
    return null;
  }
  return list.find((x) => String(x.id) === sid) || null;
}

Page({
  data: {
    rideId: "",
    peerOpenid: "",
    convId: "",
    messages: [],
    input: "",
    scrollInto: "",
    loading: false,
    errorText: "",
    isSending: false
  },

  scheduleMessageReconnect() {
    if (!this._messageWatchEnabled) {
      return;
    }
    const retry = Number(this._msgRetryCount || 0) + 1;
    this._msgRetryCount = retry;
    const delay = Math.min(16000, 1000 * Math.pow(2, Math.min(retry - 1, 4)));
    if (this._msgReconnectTimer) {
      clearTimeout(this._msgReconnectTimer);
    }
    this._msgReconnectTimer = setTimeout(() => {
      this._msgReconnectTimer = null;
      if (!this._messageWatchEnabled) {
        return;
      }
      this.reload();
    }, delay);
  },

  clearMessageReconnectTimer() {
    if (this._msgReconnectTimer) {
      clearTimeout(this._msgReconnectTimer);
      this._msgReconnectTimer = null;
    }
  },

  stopMessageWatcher() {
    this.clearMessageReconnectTimer();
    cloudChat.safeCloseWatcher(this._msgWatcher);
    this._msgWatcher = null;
    this._msgWatchToken = 0;
  },

  onLoad(options) {
    const rideId = options.rideId ? String(options.rideId) : options.id ? String(options.id) : "";
    const peer = options.peer ? String(options.peer) : "";
    const ok = authStore.ensureLogin({
      reason: "聊天需要先登录",
      redirectUrl:
        rideId && peer
          ? `/pages/ride-chat/ride-chat?rideId=${encodeURIComponent(rideId)}&peer=${encodeURIComponent(peer)}`
          : "/pages/messages/messages"
    });
    if (!ok) {
      return;
    }
    rideService.init();
    if (!rideId || !peer) {
      wx.showToast({ title: "缺少行程", icon: "none" });
      return;
    }
    rideService
      .getById(rideId)
      .then((ride) => {
        if (!ride) {
          wx.showToast({ title: "行程不存在", icon: "none" });
          return;
        }
        const convId = cloudChat.convIdOf(rideId, peer);
        this.setData({ rideId, peerOpenid: peer, convId });
        this._messageWatchEnabled = true;
        this._msgRetryCount = 0;
        this.reload();
      })
      .catch(() => wx.showToast({ title: "加载失败", icon: "none" }));
  },

  onUnload() {
    this._messageWatchEnabled = false;
    this.stopMessageWatcher();
    refreshMessageBadge();
  },

  onShow() {
    if (!this.data.convId) {
      return;
    }
    this._messageWatchEnabled = true;
    this._msgRetryCount = 0;
    if (!this._msgWatcher) {
      this.reload();
    }
  },

  onHide() {
    this._messageWatchEnabled = false;
    this.stopMessageWatcher();
  },

  reload() {
    if (!this._messageWatchEnabled) {
      return;
    }
    const { convId } = this.data;
    this.stopMessageWatcher();
    this.setData({
      loading: true,
      errorText: ""
    });
    const token = Date.now();
    this._msgWatchToken = token;
    this._msgWatcher = cloudChat.watchMessages(
      convId,
      (rows) => {
        if (this._msgWatchToken !== token) {
          return;
        }
        this._msgRetryCount = 0;
        this.clearMessageReconnectTimer();
        const me = authStore.getOpenid();
        const messages = rows.map((m) => {
          const from = String(m.fromOpenid || "");
          const mine = from === String(me);
          const t = Number(m.createdAt) || 0;
          return {
            id: String(m._id || m.id || ""),
            text: String(m.text || ""),
            timeText: t ? timeText(t) : "",
            mine,
            sending: false,
            failed: false
          };
        });
        const patch = {
          messages,
          loading: false,
          errorText: ""
        };
        const last = rows && rows.length ? rows[rows.length - 1] : null;
        if (last && Number(last.createdAt)) {
          const ts = Number(last.createdAt);
          chatReadStore.markRead(convId, ts);
          if (wx.cloud && typeof wx.cloud.callFunction === "function") {
            wx.cloud.callFunction({
              name: "chatReadBatchMark",
              data: { items: [{ convId, lastReadAt: ts }] }
            }).catch(() => {});
          }
          refreshMessageBadge();
        }
        if (messages.length) {
          const lastId = messages[messages.length - 1].id;
          if (lastId) {
            patch.scrollInto = `m-${lastId}`;
          }
        }
        this.setData(patch);
      },
      (err) => {
        if (this._msgWatchToken !== token) {
          return;
        }
        if (cloudChat.isIgnorableWatchError(err)) {
          this.setData({
            loading: false,
            errorText: "网络波动，正在重连…"
          });
          this.scheduleMessageReconnect();
          return;
        }
        this.setData({
          loading: false,
          errorText: "加载聊天失败，请稍后重试"
        });
        wx.showToast({ title: "加载聊天失败", icon: "none" });
        this.scheduleMessageReconnect();
      }
    );
  },

  onInput(e) {
    this.setData({ input: e.detail.value });
  },

  sendWithOptimistic(text, tempId) {
    const { rideId, peerOpenid, convId } = this.data;
    const msgText = String(text || "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .trim();
    const id = tempId || `temp_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    if (!msgText || !rideId || !peerOpenid) {
      return;
    }
    if (msgText.length > 500) {
      wx.showToast({ title: "消息最多 500 字", icon: "none" });
      return;
    }
    const optimisticRow = {
      id,
      text: msgText,
      timeText: timeText(Date.now()),
      mine: true,
      sending: true,
      failed: false
    };
    this.setData({
      messages: upsertMessage(this.data.messages, optimisticRow),
      scrollInto: `m-${id}`,
      isSending: true
    });
    cloudChat
      .sendMessage({ rideId, toOpenid: peerOpenid, text: msgText })
      .then((r) => {
        if (!r || r.ok !== true) {
          this.setData({
            messages: upsertMessage(this.data.messages, {
              id,
              sending: false,
              failed: true
            }),
            isSending: false
          });
          wx.showToast({ title: (r && r.message) || "发送失败", icon: "none" });
          return;
        }
        this.setData({
          messages: upsertMessage(this.data.messages, {
            id,
            sending: false,
            failed: false
            }),
            isSending: false
        });
        if (typeof r.createdAt === "number") {
          chatReadStore.markRead(convId, r.createdAt);
          if (wx.cloud && typeof wx.cloud.callFunction === "function") {
            wx.cloud.callFunction({
              name: "chatReadBatchMark",
              data: { items: [{ convId, lastReadAt: r.createdAt }] }
            }).catch(() => {});
          }
          refreshMessageBadge();
        }
      })
      .catch((err) => {
        this.setData({
          messages: upsertMessage(this.data.messages, {
            id,
            sending: false,
            failed: true
          }),
          isSending: false
        });
        wx.showToast({ title: (err && err.message) || "发送失败", icon: "none" });
      });
  },

  onSend() {
    if (this.data.isSending) {
      return;
    }
    const text = String(this.data.input || "").trim();
    if (!text) {
      return;
    }
    this.setData({ input: "" });
    this.sendWithOptimistic(text, "");
  },

  onRetryFailed(e) {
    const id = String(e.currentTarget.dataset.id || "");
    const row = findMessageById(this.data.messages, id);
    if (!row || !row.failed || row.sending) {
      return;
    }
    this.sendWithOptimistic(String(row.text || ""), id);
  }
});
