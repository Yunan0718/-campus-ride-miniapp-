const messageCenter = require("./message-center.js");
const chatReadStore = require("../services/chat-read-store.js");

function refreshMessageBadge() {
  const n = messageCenter.unreadCount();
  try {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1];
    if (!page || typeof page.getTabBar !== "function") {
      return;
    }
    const bar = page.getTabBar();
    if (bar) {
      const extra =
        bar.data && typeof bar.data.chatUnread === "number"
          ? Number(bar.data.chatUnread) || 0
          : page.data && typeof page.data.chatUnread === "number"
            ? Number(page.data.chatUnread) || 0
            : 0;
      bar.setData({ messageBadge: n + extra });
    }
  } catch {
    // ignore
  }
}

module.exports = {
  refreshMessageBadge
};
