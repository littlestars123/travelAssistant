const store = require('../../utils/store');

Page({
  data: {
    tab: 'overview',
    tabs: [
      { id: 'overview', label: '总览' },
      { id: 'transport', label: '交通' },
      { id: 'itinerary', label: '行程' },
      { id: 'hotels', label: '酒店' },
      { id: 'weather', label: '天气' },
      { id: 'culture', label: '文化' }
    ],
    result: null
  },

  onShow() {
    const app = getApp();
    this.setData({ result: app.globalData.result || null });
  },

  setTab(e) {
    this.setData({ tab: e.currentTarget.dataset.id });
  },

  onShareAppMessage() {
    const result = this.data.result;
    const title =
      result && result.parsed
        ? result.parsed.departure + '→' + result.parsed.destination
        : '旅行方案';
    return { title: title, path: '/pages/plan/plan' };
  },

  exportText() {
    const result = this.data.result;
    if (!result || !result.intro) {
      wx.showToast({ title: '暂无方案', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: result.intro,
      success() {
        wx.showToast({ title: '已复制方案文本', icon: 'none' });
      }
    });
  }
});
