/**
 * 自定义 TabBar（微信约定：项目根目录 custom-tab-bar）
 * 与 Tab 页 onShow 中 getTabBar().setData({ selected }) 同步选中态
 */
const TAB_LIST = [
  { pagePath: "/pages/index/index", text: "首页" },
  { pagePath: "/pages/messages/messages", text: "消息" },
  { pagePath: "/pages/profile/profile", text: "我的" }
];

const messageCenter = require("../utils/message-center.js");
const authStore = require("../services/auth-store.js");
const cloudChat = require("../services/cloud-chat.js");
const chatReadStore = require("../services/chat-read-store.js");

function resolveConversationId(row) {
  if (!row || typeof row !== "object") {
    return "";
  }
  return String(row.convId || row._id || "");
}

Component({
  data: {
    selected: 0,
    messageBadge: 0,
    chatUnread: 0,
    list: TAB_LIST
  },

  lifetimes: {
    attached() {
      this.syncSelected();
      this.refreshBadge();
      this.startChatWatcher();
    },
    detached() {
      this.stopChatWatcher();
    }
  },

  methods: {
    scheduleTabBarReconnect() {
      if (!this._chatWatchEnabled) {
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
        if (!this._chatWatchEnabled) {
          return;
        }
        this.startChatWatcher();
      }, delay);
    },

    clearTabBarReconnectTimer() {
      if (this._convReconnectTimer) {
        clearTimeout(this._convReconnectTimer);
        this._convReconnectTimer = null;
      }
    },

    refreshBadge() {
      const n = messageCenter.unreadCount();
      const extra = Number(this.data.chatUnread) || 0;
      this.setData({ messageBadge: n + extra });
    },

    startChatWatcher() {
      this.stopChatWatcher();
      this._chatWatchEnabled = true;
      if (!authStore.isLoggedIn()) {
        this.setData({ chatUnread: 0 }, () => this.refreshBadge());
        return;
      }
      const token = Date.now();
      this._convWatchToken = token;
      this._convWatcher = cloudChat.watchMyConversations(
        (rows) => {
          if (this._convWatchToken !== token) {
            return;
          }
          const unread = (Array.isArray(rows) ? rows : []).filter((c) => {
            const id = resolveConversationId(c);
            const lastAt = Number(c.lastAt) || 0;
            const localReadAt = chatReadStore.getLastReadAt(id);
            const cloudReadAt = Number(c.readAt) || 0;
            const lastReadAt = Math.max(localReadAt, cloudReadAt);
            if (id && cloudReadAt > localReadAt) {
              chatReadStore.markRead(id, cloudReadAt);
            }
            return Boolean(id && lastAt > lastReadAt);
          }).length;
          this._convRetryCount = 0;
          this.clearTabBarReconnectTimer();
          this.setData({ chatUnread: unread }, () => this.refreshBadge());
        },
        (err) => {
          if (this._convWatchToken !== token) {
            return;
          }
          if (cloudChat.isIgnorableWatchError(err)) {
            this.scheduleTabBarReconnect();
            return;
          }
          this.setData({ chatUnread: 0 }, () => this.refreshBadge());
          this.scheduleTabBarReconnect();
        }
      );
    },

    stopChatWatcher() {
      this._chatWatchEnabled = false;
      this._convRetryCount = 0;
      this.clearTabBarReconnectTimer();
      cloudChat.safeCloseWatcher(this._convWatcher);
      this._convWatcher = null;
      this._convWatchToken = 0;
    },

    /** 根据当前页面路由同步高亮，避免仅依赖各页 onShow 时序问题 */
    syncSelected() {
      const pages = getCurrentPages();
      if (!pages.length) return;
      const route = pages[pages.length - 1].route || "";
      let selected = 0;
      if (route === "pages/messages/messages") {
        selected = 1;
      } else if (route === "pages/profile/profile") {
        selected = 2;
      }
      this.setData({ selected });
    },

    switchTab(e) {
      const index = Number(e.currentTarget.dataset.index);
      if (Number.isNaN(index) || index < 0 || index >= TAB_LIST.length) return;
      const url = TAB_LIST[index].pagePath;
      if ((url === "/pages/messages/messages" || url === "/pages/profile/profile") && !authStore.isLoggedIn()) {
        authStore.ensureLogin({
          reason: "消息和我的需要先登录",
          redirectUrl: url
        });
        return;
      }
      this.startChatWatcher();
      wx.switchTab({
        url,
        fail: () => wx.showToast({ title: "切换失败", icon: "none" })
      });
    }
  }
});
