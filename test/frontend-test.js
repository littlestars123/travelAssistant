/**
 * 前端逻辑验证：用轻量 DOM 桩加载 public/app.js，
 * 模拟浏览器 fetch 与 DOM API，跑通"发送查询 → 渲染四阶段卡片"全流程
 */
'use strict';

// ---------- 极简 DOM 桩 ----------
class FakeEl {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.dataset = {};
    this._listeners = {};
    this.style = {};
    this.value = '';
    this.className = '';
    this._classes = new Set();
    this.selectedIndex = 0;
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this.disabled = false;
    this.classList = {
      add: (c) => this._classes.add(c),
      remove: (c) => this._classes.delete(c),
      contains: (c) => this._classes.has(c),
      toggle: (c, force) => {
        if (force === true) this._classes.add(c);
        else if (force === false) this._classes.delete(c);
        else if (this._classes.has(c)) this._classes.delete(c);
        else this._classes.add(c);
      }
    };
  }
  set innerHTML(v) {
    this._innerHTML = String(v);
    // 从 HTML 中提取 data-text / data-day / data-panel 等（供测试断言）
    this._html = this._innerHTML;
  }
  get innerHTML() { return this._innerHTML || ''; }
  get options() { return this._options || []; }
  set options(v) { this._options = v; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); }
  querySelector(sel) {
    // 简单桩：返回一个挂载到本元素下的子元素（保持 DOM 树完整）
    const child = new FakeEl('div');
    this.appendChild(child);
    return child;
  }
  querySelectorAll(sel) { return []; }
  click() { (this._listeners.click || []).forEach((f) => f()); }
}

const els = {};
function makeEl(tag, id) {
  const el = new FakeEl(tag);
  if (id) els[id] = el;
  return el;
}

global.document = {
  getElementById(id) { return els[id] || (els[id] = new FakeEl('div')); },
  createElement(tag) { return new FakeEl(tag); },
  querySelectorAll() { return []; }
};

const chatEl = new FakeEl('div');
els['chat'] = chatEl;

// ---------- fetch 桩 ----------
let fetchCount = 0;
const realFetch = global.fetch; // Node 原生 fetch
const cityList = require('../data').CITIES.map((c) => ({ id: c.id, name: c.name, pinyin: c.pinyin, province: c.province, tier: c.tier, tagline: c.tagline }));

// LLM 样例结果：请求 mock LLM 服务（若未运行则回退规则，测试自动跳过 LLM 渲染断言）
let llmSample = null;
(async () => {
  try {
    const agent = require('../lib/agent');
    llmSample = await agent.runAsync('从北京到杭州，12月20日出发，玩3天', {
      llmConfig: { baseURL: 'http://127.0.0.1:3999/v1', apiKey: 'mock-key', model: 'mock-llm' }
    });
  } catch (e) {
    llmSample = null;
  }
})();

global.fetch = async (url, opts) => {
  fetchCount++;
  if (url === '/api/cities') {
    return { json: async () => ({ cities: cityList }) };
  }
  if (url === '/api/config') {
    return { json: async () => ({ llm: { enabled: false, baseURL: '', model: '', note: '未配置 LLM' } }) };
  }
  if (url === '/api/travel') {
    const body = JSON.parse(opts.body);
    const agent = require('../lib/agent');
    if (body.llmConfig) {
      return { json: async () => (llmSample && llmSample.mode === 'llm' ? llmSample : agent.run(body.text)) };
    }
    return { json: async () => agent.run(body.text) };
  }
  // 外部 URL（如 mock LLM 服务）透传给真实 fetch
  if (String(url).startsWith('http')) {
    return realFetch(url, opts);
  }
  throw new Error('unknown url ' + url);
};

// localStorage 桩
global.localStorage = {
  _s: {},
  getItem(k) { return this._s[k] !== undefined ? this._s[k] : null; },
  setItem(k, v) { this._s[k] = String(v); },
  removeItem(k) { delete this._s[k]; }
};

// ---------- 加载前端脚本 ----------
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'app.js'), 'utf8');
const ctx = vm.createContext({ document, fetch, console, setTimeout, clearInterval, setInterval, clearTimeout, localStorage: global.localStorage });
vm.runInContext(code, ctx);

// 递归收集所有元素的 innerHTML
function collectHtml(el, out) {
  if (el._innerHTML) out.push(el._innerHTML);
  for (const c of el.children || []) collectHtml(c, out);
}

// ---------- 等待初始化 ----------
setTimeout(async () => {
  try {
    // 初始化后：下拉框应有城市
    const fromSel = els['from'];
    const toSel = els['to'];
    console.log('[init] from.value:', fromSel.value, '| to.value:', toSel.value, '| date:', els['date'].value);

    // 欢迎消息应已渲染
    const parts = [];
    collectHtml(chatEl, parts);
    const allHtml = parts.join('\n');
    console.log('[welcome] 包含"我能做什么":', allHtml.includes('我能做什么'));

    // 发送一条真实查询（app.js 顶层有 send 函数）
    const ctxSend = vm.runInContext('send', ctx);
    await ctxSend('从北京到杭州，12月20日出发，玩3天');

    // 等待渲染完成
    setTimeout(() => {
      const parts2 = [];
      collectHtml(chatEl, parts2);
      const html = parts2.join('\n');
      const checks = ['交通路线', '行程规划', '天气与穿搭', '历史文化故事', '直飞', '西湖', '第1天', '装备清单', '灵隐寺'];
      let allOk = true;
      for (const c of checks) {
        const ok = html.includes(c);
        if (!ok) allOk = false;
        console.log(`[render] 包含"${c}":`, ok);
      }
      console.log('[fetch calls]:', fetchCount);

      // ---- 设置弹窗开关回归测试 ----
      const mask = els['settingsMask'];
      const opened = () => mask.classList.contains('open');
      console.log('[modal] 初始应关闭:', !opened());
      els['settingsBtn'].click();
      console.log('[modal] 点击⚙️后应打开:', opened());
      els['settingsClose'].click();
      console.log('[modal] 点击✕后应关闭:', !opened());
      els['settingsBtn'].click();
      els['cfgBaseURL'].value = 'http://127.0.0.1:3999/v1';
      els['cfgApiKey'].value = 'mock-key';
      els['cfgModel'].value = 'mock-llm';
      els['cfgEnabled'].checked = true;
      els['cfgSave'].click();
      console.log('[modal] 保存后应自动关闭:', !opened());
      const modalOk = !opened() && mask._classes.has('open') === false;
      // 再次打开验证可重复开关
      els['settingsBtn'].click();
      const reopen = opened();
      els['settingsClose'].click();
      console.log('[modal] 可再次打开并关闭:', reopen && !opened());
      const modalAll = modalOk && reopen && !opened();

      // ---- 第二阶段：LLM 模式渲染 ----
      if (llmSample && llmSample.mode === 'llm') {
        // 通过设置面板启用 LLM
        els['cfgBaseURL'].value = 'http://127.0.0.1:3999/v1';
        els['cfgApiKey'].value = 'mock-key';
        els['cfgModel'].value = 'mock-llm';
        els['cfgEnabled'].checked = true;
        els['cfgSave'].click();
        vm.runInContext('send', ctx)('从北京到杭州，12月20日出发，玩3天').then(() => {
          setTimeout(() => {
            const parts3 = [];
            collectHtml(chatEl, parts3);
            const html3 = parts3.join('\n');
            const llmChecks = ['智能体思考过程', 'LLM plan-execute', 'plan_transport', 'get_weather_advice', '展开/收起', 'LLM 提示', 'LLM 旅行随笔'];
            let llmOk = true;
            for (const c of llmChecks) {
              const ok = html3.includes(c);
              if (!ok) llmOk = false;
              console.log(`[render-llm] 包含"${c}":`, ok);
            }
            console.log(allOk && llmOk && modalAll ? '[TEST] 前端渲染全流程 PASS（含 LLM 模式）' : '[TEST] 存在缺失内容');
            process.exit(allOk && llmOk && modalAll ? 0 : 1);
          }, 800);
        });
      } else {
        console.log('[render-llm] SKIP（mock LLM 服务未运行，回退规则模式）');
        console.log(allOk && modalAll ? '[TEST] 前端渲染全流程 PASS（规则模式）' : '[TEST] 存在缺失内容');
        process.exit(allOk && modalAll ? 0 : 1);
      }
    }, 800);
  } catch (e) {
    console.log('[TEST-ERROR]', e.message, e.stack);
    process.exit(1);
  }
}, 300);
