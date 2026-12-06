const store = require('../../utils/store');

Page({
  data: {
    sessions: []
  },
  onShow() {
    const sessions = store.loadSessions().map((s) => {
      const d = s.updatedAt ? new Date(s.updatedAt) : null;
      const pad = (n) => String(n).padStart(2, '0');
      const text = d
        ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
        : '';
      return Object.assign({}, s, { updatedAtText: text });
    });
    this.setData({ sessions });
  },
  open(e) {
    const id = e.currentTarget.dataset.id;
    const s = store.getSession(id);
    if (!s) return;
    const app = getApp();
    app.globalData.sessionId = id;
    app.globalData.messages = s.messages || [];
    app.globalData.result = s.result || null;
    wx.switchTab({ url: '/pages/index/index' });
  },
  remove(e) {
    const id = e.currentTarget.dataset.id;
    const list = store.loadSessions().filter((x) => x.id !== id);
    store.saveSessions(list);
    this.setData({ sessions: list });
  },
  clearAll() {
    wx.showModal({
      title: '清空历史',
      content: '删除全部本地会话？',
      success: (res) => {
        if (res.confirm) {
          store.saveSessions([]);
          this.setData({ sessions: [] });
        }
      }
    });
  }
});
