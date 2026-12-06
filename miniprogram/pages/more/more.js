const store = require('../../utils/store');
const llm = require('../../utils/llm');

Page({
  data: {
    online: true,
    model: 'deepseek-flash',
    memories: [],
    wm: '暂无工作记忆'
  },
  onShow() {
    const cfg = llm.getConfig();
    const mems = store.loadMemories();
    const app = getApp();
    const r = app.globalData.result;
    const parsed = (r && r.parsed) || {};
    this.setData({
      online: !!(cfg.enabled && cfg.apiKey),
      model: cfg.model,
      memories: mems.slice().reverse().slice(0, 10),
      wm: parsed.destination
        ? '当前：' + (parsed.departure || '') + ' → ' + parsed.destination + ' · ' + parsed.days + '天 · ' + parsed.budget
        : '暂无工作记忆'
    });
  },
  toggleLLM() {
    const cfg = llm.getConfig();
    const next = Object.assign({}, cfg, { enabled: cfg.enabled === false });
    llm.setConfig(next);
    this.setData({
      online: !!(next.enabled && next.apiKey),
      model: next.model
    });
    wx.showToast({ title: next.enabled ? '已开启在线推理' : '已切换离线', icon: 'none' });
  },
  clearMem() {
    store.saveMemories([]);
    this.setData({ memories: [] });
    wx.showToast({ title: '已清空长期记忆', icon: 'none' });
  },
  onShareAppMessage() {
    return { title: '旅行助手 · 一站式出行规划', path: '/pages/index/index' };
  }
});
