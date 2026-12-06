/* ===== 旅行助手前端逻辑 ===== */
'use strict';

const chat = document.getElementById('chat');
const inputEl = document.getElementById('input');
const sendBtn = document.getElementById('sendBtn');
const swapBtn = document.getElementById('swapBtn');
const fromSel = document.getElementById('from');
const toSel = document.getElementById('to');
const dateInput = document.getElementById('date');
const daysSel = document.getElementById('days');
const settingsBtn = document.getElementById('settingsBtn');
const settingsMask = document.getElementById('settingsMask');
const settingsClose = document.getElementById('settingsClose');
const cfgBaseURL = document.getElementById('cfgBaseURL');
const cfgApiKey = document.getElementById('cfgApiKey');
const cfgModel = document.getElementById('cfgModel');
const cfgEnabled = document.getElementById('cfgEnabled');
const cfgPreset = document.getElementById('cfgPreset');
const cfgSave = document.getElementById('cfgSave');
const cfgStatus = document.getElementById('cfgStatus');

let cities = [];
let llmState = { baseURL: '', apiKey: '', model: '', enabled: false };

/* ---------- LLM 配置状态 ---------- */
function loadLLMState() {
  try {
    const raw = localStorage.getItem('travel-llm-config');
    if (raw) Object.assign(llmState, JSON.parse(raw));
  } catch (e) { /* ignore */ }
}
function saveLLMState() {
  localStorage.setItem('travel-llm-config', JSON.stringify(llmState));
}
function llmPayload() {
  if (!llmState.enabled) return null;
  return { baseURL: llmState.baseURL, apiKey: llmState.apiKey, model: llmState.model };
}
function setModeBadge(mode, extra) {
  const badge = document.getElementById('modeBadge');
  if (!badge) return;
  if (mode === 'llm') {
    badge.textContent = `🤖 LLM 模式${extra ? ' · ' + extra : ''}`;
    badge.className = 'mode-badge llm';
  } else {
    badge.textContent = '规则引擎';
    badge.className = 'mode-badge';
  }
}

/* ---------- 工具 ---------- */
const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function pad2(n) { return String(n).padStart(2, '0'); }
function fmtDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }

function scrollBottom() { chat.scrollTop = chat.scrollHeight; }

function addUserMsg(text) {
  const div = document.createElement('div');
  div.className = 'msg user';
  div.innerHTML = `<div class="avatar">🙋</div><div class="bubble">${esc(text)}</div>`;
  chat.appendChild(div);
  scrollBottom();
  return div;
}

function addBotShell() {
  const div = document.createElement('div');
  div.className = 'msg bot';
  div.innerHTML = `<div class="avatar">🧳</div><div class="bubble"><div class="typing"><i></i><i></i><i></i></div></div>`;
  chat.appendChild(div);
  scrollBottom();
  return div.querySelector('.bubble');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- 渲染：交通 ---------- */
function renderTransport(t) {
  if (!t || !t.routes || t.routes.length === 0) return '';
  let html = '<div class="card-body">';
  for (const r of t.routes) {
    html += `<div class="route-card">
      <div class="route-head">
        <span class="route-title">${esc(r.title)}</span>
        <span class="tags">${r.tags.map((tag) => `<span class="tag${tag === '最快' || tag === '最省钱' ? ' hot' : ''}">${esc(tag)}</span>`).join('')}</span>
      </div>
      <div class="route-meta">
        <span>⏱️ 总耗时 <b class="time">${esc(r.timeText)}</b></span>
        <span>💰 总费用 <b class="cost">${esc(r.costText)}</b></span>
        <span>🔁 换乘 <b>${r.transfers} 次</b></span>
      </div>
      <div class="segments">`;
    for (const s of r.segments) {
      html += `<div class="seg">
        <div class="seg-emoji">${s.emoji}</div>
        <div class="seg-main">
          <div class="seg-name">${s.emoji} ${esc(s.modeName)} · ${esc(s.name)}</div>
          <div class="seg-route">${esc(s.from)} → ${esc(s.to)}</div>
          ${s.note ? `<div class="seg-note">${esc(s.note)}</div>` : ''}
        </div>
        <div class="seg-info">
          <div class="s-time">${esc(s.timeText)}</div>
          <div class="s-cost">¥${esc(String(s.cost).toLocaleString())}</div>
        </div>
      </div>`;
    }
    html += `</div></div>`;
  }
  if (t.recommend) html += `<div class="recommend">💡 ${esc(t.recommend)}</div>`;
  if (t.llmNote) html += `<div class="recommend llm">🤖 LLM 建议：${esc(t.llmNote)}</div>`;
  html += '</div>';
  return html;
}

/* ---------- 渲染：行程 ---------- */
function renderItinerary(it) {
  if (!it) return '';
  let html = '<div class="card-body">';
  html += `<div class="route-meta" style="margin-bottom:12px">
    <span>📅 ${esc(it.period)}</span><span>🏨 ${esc(it.hotels.tier)}住宿</span><span>💰 总预算 <b class="cost">¥${esc(String(it.budget.total).toLocaleString())}</b></span>
  </div>`;

  html += '<div class="day-tabs">';
  it.daily.forEach((d, i) => {
    html += `<button class="day-tab${i === 0 ? ' active' : ''}" data-day="${d.day}">第${d.day}天</button>`;
  });
  html += '</div>';

  it.daily.forEach((d, i) => {
    html += `<div class="day-panel${i === 0 ? ' active' : ''}" data-panel="${d.day}">
      <div class="day-heading"><b>第${d.day}天 · ${esc(d.date)}</b><span class="day-theme">${esc(d.theme)}</span></div>
      <div class="timeline">`;
    for (const e of d.entries) {
      html += `<div class="tl-item">
        <div class="tl-time">${esc(e.time)}</div>
        <div class="tl-dot">${e.emoji}</div>
        <div class="tl-body">
          <div class="tl-title">${e.emoji} ${esc(e.title)}</div>
          <div class="tl-detail">${esc(e.detail)}</div>
          ${e.cost ? `<div class="tl-cost">约 ¥${Math.round(e.cost)}</div>` : ''}
        </div>
      </div>`;
    }
    if (d.llmTip) {
      html += `<div class="recommend llm" style="margin:0 0 10px 0">🤖 LLM 提示：${esc(d.llmTip)}</div>`;
    }
    html += `</div><div class="budget-box"><span>当日预算 <b>约 ¥${d.budget}</b></span></div></div>`;
  });

  html += `<div class="hotel-box">
    <span>🏨 <b>${esc(it.hotels.name)}</b>（约¥${it.hotels.price}/晚 × ${it.hotels.nights}晚）</span>
    <span>📍 ${esc(it.hotels.desc)}</span>
  </div>`;
  html += '</div>';
  return html;
}

/* ---------- 渲染：天气穿搭 ---------- */
function renderWeather(w) {
  if (!w) return '';
  let html = '<div class="card-body">';
  html += `<div class="weather-banner">
    <div class="w-emoji">${w.band.emoji}</div>
    <div class="w-main">
      <div>${esc(w.cityName)} · ${esc(w.period)} <span class="w-temp">${esc(String(w.avgTemp))}℃</span> <span class="tag hot">${esc(w.band.label)}</span></div>
      <div class="w-summary">${esc(w.summary)}</div>
    </div>
    <div class="month-chips">${w.months.map((m) => `<div class="month-chip"><b>${m.name}</b>${m.lo}~${m.hi}℃<br/>降水${m.rain}天</div>`).join('')}</div>
  </div>`;

  html += `<div class="sub-block"><h4>🧥 穿搭建议 <span style="font-weight:400;color:var(--ink-2);font-size:12px">${esc(w.band.summary)}</span></h4>
    <ul class="outfit-list">${w.band.outfits.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
    <div class="outfit-tip">💡 ${esc(w.band.tip)}</div>
  </div>`;

  html += `<div class="sub-block"><h4>🎒 出行装备清单</h4><div class="gear-grid">`;
  for (const g of w.gear) {
    html += `<div class="gear-item"><b>${g.emoji} ${esc(g.item)}</b><span class="why">${esc(g.why)}</span></div>`;
  }
  html += '</div></div>';
  if (w.llmNote) {
    html += `<div class="recommend llm">🤖 LLM 提示：${esc(w.llmNote)}</div>`;
  }
  html += '</div>';
  return html;
}

/* ---------- 渲染：文化故事 ---------- */
function renderCulture(c) {
  if (!c) return '';
  let html = '<div class="card-body">';
  html += `<div class="culture-narrative">${esc(c.narrative)}</div>`;

  html += `<div class="story-block"><h4>📜 城市历史</h4><div class="story-item">${esc(c.history)}</div></div>`;

  html += `<div class="story-block"><h4>📖 传说与故事</h4>`;
  for (const s of c.stories) html += `<div class="story-item">${esc(s)}</div>`;
  html += '</div>';

  html += `<div class="story-block"><h4>🏛️ 必看景点的故事</h4>`;
  for (const a of c.topAttractions) {
    html += `<div class="spot-card">
      <div class="spot-head"><span class="spot-name">${esc(a.name)}</span><span class="tag">${esc(a.type)}</span><span class="rating">★ ${a.rating}</span></div>
      <div class="spot-desc">${esc(a.desc)}</div>
      <div class="spot-story">${esc(a.story)}</div>
    </div>`;
  }
  html += '</div>';

  html += `<div class="story-block"><h4>🎎 民俗节庆</h4><div class="story-item">${esc(c.customs)}</div></div>`;

  if (c.figures.length) {
    html += `<div class="story-block"><h4>🏆 历史人物</h4><div class="figure-chips">${c.figures.map((f) => `<span class="figure-chip">${esc(f)}</span>`).join('')}</div></div>`;
  }

  if (c.llmStories && c.llmStories.length) {
    html += `<div class="story-block"><h4>✍️ LLM 旅行随笔</h4>`;
    for (const s of c.llmStories) html += `<div class="story-item llm-story">${esc(s)}</div>`;
    html += '</div>';
  }

  html += `<div class="story-block"><h4>🥢 美食文化</h4><div class="food-chips">${c.foodCulture.map((f) => `<span class="food-chip" title="${esc(f)}">${esc(f.split('：')[0])}</span>`).join('')}</div></div>`;
  html += '</div>';
  return html;
}

/* ---------- 主渲染 ---------- */
function renderResult(bubble, data) {
  const noteHtml = data.parsed.notes && data.parsed.notes.length
    ? `<div class="agent-note">${data.parsed.notes.map((n) => `📌 ${esc(n)}`).join('<br/>')}</div>`
    : '';
  let modeLine = '';
  if (data.mode === 'llm') {
    const model = data.llm && data.llm.model ? esc(data.llm.model) : '';
    const overridden = data.llm && data.llm.intentOverridden ? '（LLM 已自动修正意图解析）' : '';
    const cityData = data.llm && data.llm.cityData && data.llm.cityData.length
      ? `<br/>🗺️ ${data.llm.cityData.map((c) => esc(c.name)).join('、')} 不在本地城市库，其资料由 <b>LLM 生成</b>（估算数据，出行前建议核实）`
      : '';
    modeLine = `<div class="agent-note llm-note">🤖 本方案由 <b>LLM plan-execute 模式</b>生成（${model}）${overridden}：LLM 制定计划 → 本地工具执行 → LLM 综合输出。数据来源于本地工具，真实可查。${cityData}</div>`;
  } else if (data.llmError) {
    modeLine = `<div class="agent-note warn-note">⚠️ LLM 模式调用失败（${esc(data.llmError)}），已自动回退规则引擎，以下方案由确定性引擎生成。</div>`;
  }
  const introHtml = data.intro ? `<div class="agent-note">${esc(data.intro)}</div>` : '';

  let html = `${noteHtml}${modeLine}${introHtml}<div class="result">`;
  const cards = [];

  if (data.transport && data.transport.routes && data.transport.routes.length) {
    cards.push({ emoji: '🚄', title: '交通路线 · 多种方式任选', sub: `${data.parsed.departure.name} → ${data.parsed.destination.name}`, body: renderTransport(data.transport) });
  } else if (data.transport && data.transport.error) {
    cards.push({ emoji: '🚄', title: '交通路线', sub: '', body: `<div class="card-body"><div class="error-box">${esc(data.transport.error)}</div></div>` });
  }
  if (data.itinerary) {
    cards.push({ emoji: '🗺️', title: '行程规划 · 吃喝住行时间线', sub: `${data.itinerary.days}天 · ${data.itinerary.cityName}`, body: renderItinerary(data.itinerary) });
  }
  if (data.weather) {
    cards.push({ emoji: '🌤️', title: '天气与穿搭建议', sub: `${data.weather.band.emoji} ${data.weather.band.label}`, body: renderWeather(data.weather) });
  }
  if (data.culture) {
    cards.push({ emoji: '📖', title: '历史文化故事', sub: data.culture.tagline, body: renderCulture(data.culture) });
  }

  if (cards.length === 0) {
    html += `<div class="error-box">抱歉，暂时无法生成方案，请换个说法试试～</div>`;
  }

  cards.forEach((card, i) => {
    html += `<div class="card" style="animation-delay:${i * 0.18}s">
      <div class="card-head"><span class="ph-emoji">${card.emoji}</span><h3>${esc(card.title)}</h3><span class="ph-sub">${esc(card.sub)}</span></div>
      ${card.body}
    </div>`;
  });

  // LLM 模式：展示 plan-execute 思考过程
  if (data.mode === 'llm' && data.llm && data.llm.plan && data.llm.plan.length) {
    let procHtml = `<div class="card" style="animation-delay:${cards.length * 0.18}s">
      <div class="card-head"><span class="ph-emoji">🧠</span><h3>智能体思考过程（plan → execute）</h3>
      <span class="ph-sub"><button class="proc-toggle" data-target="proc-${data.llm.usage || 0}">展开/收起</button></span></div>
      <div class="card-body" id="proc-${data.llm.usage || 0}" style="display:none">
        <div class="proc-analysis">💭 ${esc(data.llm.analysis || '')}</div>
        <div class="proc-steps">`;
    data.llm.plan.forEach((p) => {
      const args = Object.keys(p.args || {}).map((k) => `${k}=${esc(p.args[k])}`).join(' ');
      procHtml += `<div class="proc-step">
        <div class="proc-step-head"><span class="proc-step-no">${p.step}</span>
          <b>${esc(p.tool)}</b>${args ? `<span class="proc-args">${args}</span>` : ''}
          <span class="proc-status ${p.result === '成功' ? 'ok' : 'bad'}">${esc(p.result)}</span>
        </div>
        ${p.purpose ? `<div class="proc-purpose">${esc(p.purpose)}</div>` : ''}
      </div>`;
    });
    procHtml += `</div>
        <div class="proc-foot">📊 意图解析：${esc(JSON.stringify(data.llm.intent || {}))}${data.llm.intentOverridden ? '（已覆盖规则解析）' : ''} · 模型：${esc(data.llm.model || '')} · tokens：${data.llm.usage || 0}</div>
      </div>
    </div>`;
    html += procHtml;
  }

  if (data.suggestions && data.suggestions.length) {
    html += `<div class="card" style="animation-delay:${cards.length * 0.18}s">
      <div class="card-head"><span class="ph-emoji">💬</span><h3>还想怎么调整？</h3></div>
      <div class="card-body"><div class="suggestions">${data.suggestions.map((s) => `<button class="sugg" data-text="${esc(s.text)}">${esc(s.label)}</button>`).join('')}</div></div>
    </div>`;
  }

  html += '</div>';
  bubble.innerHTML = html;

  // 绑定交互
  bubble.querySelectorAll('.sugg').forEach((btn) => btn.addEventListener('click', () => send(btn.dataset.text)));
  bubble.querySelectorAll('.proc-toggle').forEach((btn) =>
    btn.addEventListener('click', () => {
      const panel = bubble.querySelector('#' + btn.dataset.target);
      if (panel) panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    })
  );
  bubble.querySelectorAll('.day-tab').forEach((tab) =>
    tab.addEventListener('click', () => {
      const day = tab.dataset.day;
      bubble.querySelectorAll('.day-tab').forEach((t) => t.classList.toggle('active', t === tab));
      bubble.querySelectorAll('.day-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === day));
    })
  );
  scrollBottom();
}

function renderError(bubble, msg) {
  bubble.innerHTML = `<div class="error-box">😕 ${esc(msg)}</div>`;
}

/* ---------- 发送 ---------- */
let busy = false;

async function send(text) {
  if (busy) return;
  const query = String(text || '').trim();
  if (!query) return;
  busy = true;
  sendBtn.disabled = true;

  addUserMsg(query);
  const bubble = addBotShell();

  const statuses = ['🚄 正在规划交通路线…', '🗺️ 正在安排行程…', '🌤️ 查询当地天气…', '📖 准备历史文化故事…'];
  const statusEl = bubble.querySelector('.typing');
  let si = 0;
  const timer = setInterval(() => {
    si = (si + 1) % statuses.length;
    if (statusEl) statusEl.innerHTML = statuses[si];
  }, 900);

  try {
    const payload = { text: query };
    const llm = llmPayload();
    if (llm) payload.llmConfig = llm;
    const res = await fetch('/api/travel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    clearInterval(timer);
    if (data.ok) {
      setModeBadge(data.mode, data.mode === 'llm' ? data.llm && data.llm.model : '');
      renderResult(bubble, data);
    } else {
      renderError(bubble, (data.parsed && data.parsed.notes && data.parsed.notes.join('；')) || data.error || '未识别你的需求，请补充出发地与目的地～');
    }
  } catch (err) {
    clearInterval(timer);
    renderError(bubble, '网络异常，请稍后再试');
    console.error(err);
  } finally {
    busy = false;
    sendBtn.disabled = false;
  }
}

/* ---------- 初始化 ---------- */
function initWelcome() {
  const bubble = addBotShell();
  bubble.innerHTML = `<div class="agent-note">👋 你好！我是<b>旅行助手</b>，帮你一站式搞定出行：</div>
  <div class="result">
    <div class="card">
      <div class="card-head"><span class="ph-emoji">🚄</span><h3>我能做什么？</h3></div>
      <div class="card-body" style="font-size:14px;line-height:2">
        <div>① <b>交通路线</b>：高铁 / 飞机 / 轮渡 / 游轮，多种组合方案 + 费用 + 耗时</div>
        <div>② <b>行程规划</b>：景点推荐 + 吃喝住行逐日时间线 + 预算</div>
        <div>③ <b>天气穿搭</b>：根据目的地天气温度推荐穿搭与装备</div>
        <div>④ <b>历史文化</b>：城市历史、传说故事、景点背后的故事</div>
      </div>
    </div>
  </div>`;
  scrollBottom();
}

async function init() {
  loadLLMState();
  try {
    const res = await fetch('/api/cities');
    const data = await res.json();
    cities = data.cities || [];
  } catch (e) {
    cities = [];
  }
  if (cities.length) {
    fromSel.innerHTML = cities.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
    toSel.innerHTML = cities.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
    fromSel.value = 'beijing';
    toSel.value = 'hangzhou';
  }
  const def = new Date();
  def.setDate(def.getDate() + 7);
  dateInput.value = fmtDate(def);

  // 查询服务端 LLM 配置状态
  try {
    const cfgRes = await fetch('/api/config');
    const cfgData = await cfgRes.json();
    if (cfgData.llm && cfgData.llm.enabled && !llmState.enabled) {
      llmState.enabled = true;
      llmState.baseURL = cfgData.llm.baseURL || llmState.baseURL;
      llmState.model = cfgData.llm.model || llmState.model;
    }
    setModeBadge(cfgData.llm && cfgData.llm.enabled ? 'llm' : 'rule', cfgData.llm && cfgData.llm.enabled ? cfgData.llm.model : '');
    if (cfgStatus) cfgStatus.textContent = (cfgData.llm && cfgData.llm.note) || '';
  } catch (e) { /* ignore */ }

  initWelcome();

  sendBtn.addEventListener('click', () => send(buildQuery()));
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (inputEl.value.trim()) send(inputEl.value.trim());
    }
  });
  swapBtn.addEventListener('click', () => {
    const tmp = fromSel.value;
    fromSel.value = toSel.value;
    toSel.value = tmp;
  });
  document.querySelectorAll('.chip').forEach((chip) =>
    chip.addEventListener('click', () => {
      inputEl.value = '';
      send(chip.dataset.text);
    })
  );

  // LLM 设置面板
  settingsBtn.addEventListener('click', () => {
    cfgBaseURL.value = llmState.baseURL;
    cfgApiKey.value = llmState.apiKey;
    cfgModel.value = llmState.model;
    cfgEnabled.checked = llmState.enabled;
    cfgPreset.value = '';
    settingsMask.classList.add('open');
  });
  const closeSettings = () => settingsMask.classList.remove('open');
  settingsClose.addEventListener('click', closeSettings);
  settingsMask.addEventListener('click', (e) => {
    if (e.target === settingsMask) closeSettings();
  });
  cfgPreset.addEventListener('change', () => {
    const presets = {
      deepseek: { baseURL: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
      openai: { baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
      ollama: { baseURL: 'http://localhost:11434/v1', model: 'qwen2.5' },
      moonshot: { baseURL: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' }
    };
    const p = presets[cfgPreset.value];
    if (p) {
      cfgBaseURL.value = p.baseURL;
      cfgModel.value = p.model;
    }
  });
  cfgSave.addEventListener('click', () => {
    llmState.baseURL = cfgBaseURL.value.trim();
    llmState.apiKey = cfgApiKey.value.trim();
    llmState.model = cfgModel.value.trim() || 'deepseek-chat';
    llmState.enabled = cfgEnabled.checked && !!llmState.apiKey;
    saveLLMState();
    setModeBadge(llmState.enabled ? 'llm' : 'rule', llmState.enabled ? llmState.model : '');
    if (cfgStatus) {
      cfgStatus.textContent = llmState.enabled
        ? `✅ 已启用 LLM 模式（${llmState.model}），下次提问生效`
        : '已保存：未启用（需填写 API Key）';
    }
    closeSettings();
  });
}

/** 由表单拼接查询文本 */
function buildQuery() {
  const from = fromSel.options[fromSel.selectedIndex]?.text || fromSel.value;
  const to = toSel.options[toSel.selectedIndex]?.text || toSel.value;
  const d = dateInput.value ? new Date(dateInput.value + 'T00:00:00') : new Date();
  const dateText = `${d.getMonth() + 1}月${d.getDate()}日`;
  return `从${from}到${to}，${dateText}出发，${daysSel.value}天`;
}

init();
