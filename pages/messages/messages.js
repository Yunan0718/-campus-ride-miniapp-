const messageCenter = require("../../utils/message-center.js");
const { refreshMessageBadge } = require("../../utils/tabbar-badge.js");
const authStore = require("../../services/auth-store.js");
const cloudChat = require("../../services/cloud-chat.js");
const chatReadStore = require("../../services/chat-read-store.js");
const cloudNotice = require("../../services/cloud-notice.js");

/**
 * @param {number} ts
 */
function formatTime(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * @param {Record<string, string>} labels
 * @param {string} otherOpenid
 */
function convTitle(labels, otherOpenid) {
  const oid = String(otherOpenid || "");
  const map = labels && typeof labels === "object" ? labels : {};
  const nick = map[oid] ? String(map[oid]).trim() : "";
  if (nick) {
    return nick;
  }
  return oid ? `用户 ${oid.slice(-6)}` : "会话";
}

/**
 * @param {string} targetUrl
 */
function extractRideIdFromTargetUrl(targetUrl) {
  const s = String(targetUrl || "");
  const m = s.match(/[?&]id=([^&]+)/);
  if (!m || !m[1]) {
    return "";
  }
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/**
 * @param {Array<{id:string,read:boolean,timeText:string,title:string}>} list
 */
function noticeSignature(list) {
  return (Array.isArray(list) ? list : [])
    .map((x) => `${x.id}|${x.read ? 1 : 0}|${x.timeText}|${x.title}`)
    .join(";");
}

/**
 * @param {Array<{id:string,lastAt:number,unread:boolean,lastText:string,title:string}>} list
 */
function conversationSignature(list) {
  return (Array.isArray(list) ? list : [])
    .map((x) => `${x.id}|${Number(x.lastAt) || 0}|${x.unread ? 1 : 0}|${x.title}|${x.lastText}`)
    .join(";");
}

Page({
  data: {
    tab: "chat",
    conversations: [],
    chatUnread: 0,
    messages: [],
    noticeUnread: 0
  },

  scheduleConversationReconnect() {
    if (!this._conversationWatchEnabled) {
      return;
    }
    const retry = Number(this._convRetryCount || 0) + 1;
    this._convRetryCount = retry;
    const delay = Math.min(16000, 1000 * Math.pow(2, Math.min(retry - 1, 4)));
    if (this._convReconnectTimer) {
      clearTimeout(this._convReconnectTimer);
    }
    this._convReconnectTimer = setTimeout(() => {
      this._convReconnectTimer = null;
      if (!this._conversationWatchEnabled) {
        return;
      }
      this.reloadConversations();
    }, delay);
  },

  clearConversationReconnectTimer() {
    if (this._convReconnectTimer) {
      clearTimeout(this._convReconnectTimer);
      this._convReconnectTimer = null;
    }
  },

  stopConversationWatcher() {
    this.clearConversationReconnectTimer();
    cloudChat.safeCloseWatcher(this._convWatcher);
    this._convWatcher = null;
    this._convWatchToken = 0;
  },

  resetProtectedView() {
    this.stopConversationWatcher();
    this.setData({
      tab: "chat",
      conversations: [],
      chatUnread: 0,
      messages: [],
      noticeUnread: 0
    });
    refreshMessageBadge();
  },

  onHide() {
    this._conversationWatchEnabled = false;
    this.stopConversationWatcher();
  },

  onUnload() {
    this._conversationWatchEnabled = false;
    this.stopConversationWatcher();
  },

  reloadList() {
    return cloudNotice
      .listMine()
      .then((rows) => {
        (rows || []).forEach((n) => {
          messageCenter.pushMessage({
            id: n.id,
            title: n.title,
            body: n.body,
            type: n.type,
            targetUrl: n.targetUrl,
            created_at: n.created_at
          });
        });
      })
      .catch(() => {})
      .then(() => {
        const list = messageCenter.listAll().map((m) => ({
          id: m.id,
          title: m.title,
          body: m.body,
          type: String(m.type || "info"),
          read: m.read,
          targetUrl: m.targetUrl ? String(m.targetUrl) : "",
          timeText: formatTime(m.created_at)
        }));
        const noticeUnread = list.filter((m) => !m.read).length;
        const nextSig = noticeSignature(list);
        if (nextSig === this._noticeSig && noticeUnread === Number(this.data.noticeUnread || 0)) {
          return;
        }
        this._noticeSig = nextSig;
        this.setData({ messages: list, noticeUnread });
      });
  },

  reloadConversations() {
    if (!this._conversationWatchEnabled) {
      return;
    }
    this.stopConversationWatcher();
    const token = Date.now();
    this._convWatchToken = token;
    this._convWatcher = cloudChat.watchMyConversations(
      (rows) => {
        if (this._convWatchToken !== token) {
          return;
        }
        this._convRetryCount = 0;
        this.clearConversationReconnectTimer();
        const me = authStore.getOpenid();
        const conversations = rows.map((c) => {
          const id = String(c.convId || c._id || "");
          const rideId = String(c.rideId || "");
          const lastText = String(c.lastText || "");
          const lastAt = Number(c.lastAt) || 0;
          const participants = Array.isArray(c.participants) ? c.participants : [];
          const other = participants.find((x) => String(x) !== String(me)) || "";
          const labels =
            c && typeof c.participant_labels === "object"
              ? c.participant_labels
              : c && typeof c.participantLabels === "object"
                ? c.participantLabels
                : {};
          const localReadAt = chatReadStore.getLastReadAt(id);
          const cloudReadAt = Number(c.readAt) || 0;
          const lastReadAt = Math.max(localReadAt, cloudReadAt);
          if (id && cloudReadAt > localReadAt) {
            chatReadStore.markRead(id, cloudReadAt);
          }
          const unread = lastAt > lastReadAt;
          return {
            id,
            rideId,
            otherOpenid: other,
            title: convTitle(labels, other),
            lastText: lastText || "（无内容）",
            timeText: lastAt ? formatTime(lastAt) : "",
            unread,
            lastAt
          };
        });
        const chatUnread = conversations.filter((x) => x.unread).length;
        const nextSig = conversationSignature(conversations);
        if (nextSig === this._conversationSig && chatUnread === Number(this.data.chatUnread || 0)) {
          refreshMessageBadge();
          return;
        }
        this._conversationSig = nextSig;
        this.setData({ conversations, chatUnread }, () => refreshMessageBadge());
      },
      (err) => {
        if (this._convWatchToken !== token) {
          return;
        }
        this.scheduleConversationReconnect();
        // silently retry on ignorable errors
      }
    );
  },

  onShow() {
    const ok = authStore.ensureLogin({
      reason: "消息页面需要先登录",
      redirectUrl: "/pages/messages/messages"
    });
    if (!ok) {
      this.resetProtectedView();
      if (typeof this.getTabBar === "function" && this.getTabBar()) {
        this.getTabBar().setData({ selected: 0 });
      }
      return;
    }
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    this._conversationWatchEnabled = true;
    this._convRetryCount = 0;
    this.doRefresh({ silent: true });
  },

  doRefresh(opts) {
    const silent = Boolean(opts && opts.silent);
    if (this._refreshPromise) {
      return this._refreshPromise;
    }
    this._refreshPromise = this.reloadList()
      .catch(() => {})
      .finally(() => {
        refreshMessageBadge();
        this.reloadConversations();
        if (!silent) {
          wx.showToast({ title: "已刷新", icon: "none" });
        }
        this._refreshPromise = null;
      });
    return this._refreshPromise;
  },

  onManualRefresh() {
    this.doRefresh();
  },

  onPullDownRefresh() {
    this.doRefresh({ silent: true }).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab === "notice" ? "notice" : "chat";
    if (tab === this.data.tab) {
      return;
    }
    this.setData({ tab });
  },

  onTapConversation(e) {
    const id = String(e.currentTarget.dataset.id || "");
    const rideId = String(e.currentTarget.dataset.rideid || "");
    const otherOpenid = String(e.currentTarget.dataset.other || "");
    if (!id || !rideId || !otherOpenid) {
      return;
    }
    wx.navigateTo({ url: `/pages/ride-chat/ride-chat?rideId=${encodeURIComponent(rideId)}&peer=${encodeURIComponent(otherOpenid)}` });
  },

  onTapMessage(e) {
    const id = e.currentTarget.dataset.id;
    const type = String(e.currentTarget.dataset.type || "info");
    const targetUrl = String(e.currentTarget.dataset.url || "");
    if (!id) {
      return;
    }
    messageCenter.markReadById(id);
    refreshMessageBadge();
    this.reloadList();
    if (type === "booking_result") {
      const rideId = extractRideIdFromTargetUrl(targetUrl);
      const nextUrl = rideId
        ? `/pages/my-joins/my-joins?focusRideId=${encodeURIComponent(rideId)}`
        : "/pages/my-joins/my-joins";
      wx.navigateTo({
        url: nextUrl,
        fail: () => wx.showToast({ title: "跳转失败", icon: "none" })
      });
      return;
    }
    if (!targetUrl) return;
    wx.navigateTo({
      url: targetUrl,
      fail: () => wx.showToast({ title: "跳转失败", icon: "none" })
    });
  },

  onMarkAllRead() {
    messageCenter.markAllRead();
    refreshMessageBadge();
    this.reloadList();
  },

  onMarkAllChatsRead() {
    const list = this.data.conversations;
    if (!Array.isArray(list) || !list.length) {
      wx.showToast({ title: "暂无会话", icon: "none" });
      return;
    }
    const now = Date.now();
    const batch = [];
    const next = list.map((c) => {
      const id = String(c.id || "").trim();
      const lastAt = Number(c.lastAt) || now;
      if (id) {
        chatReadStore.markRead(id, lastAt);
        batch.push({ convId: id, lastReadAt: lastAt });
      }
      return Object.assign({}, c, { unread: false });
    });
    if (batch.length && wx.cloud && typeof wx.cloud.callFunction === "function") {
      wx.cloud.callFunction({ name: "chatReadBatchMark", data: { items: batch } }).catch(() => {});
    }
    this.setData({ conversations: next, chatUnread: 0 }, () => {
      refreshMessageBadge();
      wx.showToast({ title: "已全部已读", icon: "none" });
    });
    this.reloadConversations();
  }
});
