const agent = require('../../utils/agent');
const store = require('../../utils/store');
const llm = require('../../utils/llm');
const engines = require('../../utils/engines');

const EXAMPLES = [
  '从北京到杭州，12月20日出发，玩3天',
  '从上海到三亚，玩4天，豪华一点',
  '从成都到大理，玩4天，经济出行',
  '从苏州到杭州，玩2天',
  '从北京到哈尔滨，春节出发，玩5天'
];

Page({
  data: {
    messages: [],
    input: '',
    loading: false,
    loadingText: '',
    examples: EXAMPLES,
    fromIndex: 0,
    toIndex: 4,
    cities: ['北京', '杭州', '上海', '三亚', '苏州', '成都', '大理', '哈尔滨', '深圳', '广州'],
    date: '',
    days: 3,
    daysArr: [1, 2, 3, 4, 5],
    budget: 'comfort',
    budgetRange: ['budget', 'comfort', 'luxury'],
    llmLabel: 'DeepSeek deepseek-flash',
    online: true,
    fromText: '',
    toText: '',
    showModal: false
  },

  onLoad() {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    const date = d.toISOString().slice(0, 10);
    // city list from engines
    let cities = this.data.cities;
    try {
      cities = engines.cities.map((c) => c.name);
    } catch (e) {}
    const cfg = llm.getConfig();
    this.setData({
      date,
      cities,
      online: !!(cfg.enabled && cfg.apiKey),
      llmLabel: cfg.enabled ? 'DeepSeek ' + cfg.model : '离线引擎'
    });
  },

  onInput(e) {
    this.setData({ input: e.detail.value });
  },
  onFromText(e) {
    this.setData({ fromText: e.detail.value });
  },
  onToText(e) {
    this.setData({ toText: e.detail.value });
  },
  onFromChange(e) {
    this.setData({ fromIndex: Number(e.detail.value) });
  },
  onToChange(e) {
    this.setData({ toIndex: Number(e.detail.value) });
  },
  onDate(e) {
    this.setData({ date: e.detail.value });
  },
  onDays(e) {
    this.setData({ days: Number(e.detail.value) + 1 });
  },
  onBudget(e) {
    this.setData({ budget: this.data.budgetRange[Number(e.detail.value)] });
  },
  swapCities() {
    const a = this.data.fromIndex;
    this.setData({ fromIndex: this.data.toIndex, toIndex: a });
    const t = this.data.fromText;
    this.setData({ fromText: this.data.toText, toText: t });
  },
  useExample(e) {
    this.setData({ input: e.currentTarget.dataset.text });
    this.send();
  },
  toggleLLM() {
    const cfg = llm.getConfig();
    const next = Object.assign({}, cfg, { enabled: cfg.enabled === false });
    llm.setConfig(next);
    this.setData({
      online: !!(next.enabled && next.apiKey),
      llmLabel: next.enabled ? 'DeepSeek ' + next.model : '离线引擎'
    });
    wx.showToast({ title: next.enabled ? '已开启在线推理' : '已切换离线', icon: 'none' });
  },
  newSession() {
    const app = getApp();
    app.globalData.sessionId = '';
    app.globalData.messages = [];
    app.globalData.result = null;
    this.setData({ messages: [] });
  },
  sendForm() {
    const cities = this.data.cities;
    const from = this.data.fromText || cities[this.data.fromIndex] || '北京';
    const to = this.data.toText || cities[this.data.toIndex] || '杭州';
    const bm = { budget: '经济', comfort: '舒适', luxury: '豪华' };
    let t = '从' + from + '到' + to;
    if (this.data.date) t += '，' + this.data.date + '出发';
    t += '，玩' + this.data.days + '天，' + (bm[this.data.budget] || '舒适') + '档';
    this.setData({ input: t });
    this.send();
  },

  send() {
    const text = (this.data.input || '').trim();
    if (!text || this.data.loading) return;
    const app = getApp();
    app.globalData.sessionId = store.ensureSession(app.globalData.sessionId);
    const messages = this.data.messages.concat([{ role: 'user', content: text }]);
    this.setData({
      messages,
      input: '',
      loading: true,
      loadingText: this.data.online ? 'DeepSeek 在线推理中…' : '本地引擎规划中…'
    });

    agent
      .planTravel(text)
      .then((out) => {
        if (!out.ok) {
          const next = this.data.messages.concat([
            { role: 'assistant', content: out.error || '规划失败', payload: null }
          ]);
          this.setData({ messages: next, loading: false });
          return;
        }
        store.learnPrefs(text);
        app.globalData.result = out;
        const payload = {
          transport: out.transport,
          itinerary: out.itinerary,
          weather: out.weather,
          culture: out.culture,
          hotels: out.itinerary && out.itinerary.hotel_options,
          mode: out.mode
        };
        const next = this.data.messages.concat([{ role: 'assistant', content: out.intro, payload }]);
        this.setData({ messages: next, loading: false });
        store.persist(app.globalData.sessionId, next, out);
        wx.pageScrollTo({ scrollTop: 99999, duration: 200 });
      })
      .catch((e) => {
        const next = this.data.messages.concat([
          { role: 'assistant', content: '出错：' + (e && e.message), payload: null }
        ]);
        this.setData({ messages: next, loading: false });
      });
  },

  onShareAppMessage() {
    const app = getApp();
    const result = app.globalData.result;
    const title =
      result && result.parsed
        ? result.parsed.departure + '→' + result.parsed.destination + ' 旅行方案'
        : '旅行助手 · 一站式出行规划';
    const text = (result && result.intro) || '交通 · 行程 · 酒店 · 天气 · 文化';
    return {
      title: title,
      path: '/pages/index/index',
      desc: text.slice(0, 80)
    };
  }
});
