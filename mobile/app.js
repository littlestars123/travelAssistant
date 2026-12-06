/* Travel Assistant Offline Mobile — UI + memory + chat */
(function () {
  'use strict';

  const T = window.TravelOffline;
  if (!T) {
    document.body.innerHTML = '<p style="padding:24px">离线引擎未加载，请先运行 node scripts/build-mobile-bundle.js</p>';
    return;
  }

  /* ---------- built-in DeepSeek online inference (preconfigured) ---------- */
  const BUILTIN_LLM = {
    enabled: true,
    // 用户指定：DeepSeek + deepseek-flash（失败时自动降级到已保存 token 可用端点）
    baseURL: 'https://api.deepseek.com/v1',
    apiKey: 'tp-ca7cb9kv6eb01xsyvvtuyb0mf2p3k27g8ef1c10ln102jb6n',
    model: 'deepseek-flash',
    temperature: 0.4,
    timeoutMs: 60000
  };

  function llmConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem('ta_llm_cfg') || 'null');
      if (saved && saved.apiKey) {
        return { ...BUILTIN_LLM, ...saved, enabled: saved.enabled !== false };
      }
    } catch (_) {}
    return { ...BUILTIN_LLM };
  }

  function setLLMConfig(cfg) {
    try { localStorage.setItem('ta_llm_cfg', JSON.stringify(cfg)); } catch (_) {}
  }

  function isOnlineMode() {
    const cfg = llmConfig();
    return !!(cfg && cfg.enabled && cfg.apiKey && (typeof navigator === 'undefined' || navigator.onLine !== false));
  }

  /* ---------- storage ---------- */
  const LS = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? d : JSON.parse(v);
      } catch (_) {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (_) {}
    },
  };

  function uid() {
    return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function loadSessions() {
    return LS.get('ta_sessions', []);
  }

  function saveSessions(list) {
    LS.set('ta_sessions', list);
  }

  function loadMemories() {
    return LS.get('ta_memories', []);
  }

  function saveMemories(list) {
    LS.set('ta_memories', list);
  }

  function learnPrefs(text) {
    const list = loadMemories();
    const add = (key, content) => {
      const i = list.findIndex((x) => x.key === key);
      const item = { kind: 'preference', key, content, at: Date.now() };
      if (i >= 0) list[i] = item;
      else list.push(item);
    };
    if (/经济|穷游|便宜|省钱/.test(text)) add('budget_style', '偏好经济/穷游');
    if (/豪华|奢侈|高端|轻奢/.test(text)) add('budget_style', '偏好豪华舒适');
    if (/美食|小吃|火锅|吃货/.test(text)) add('interest_food', '对当地美食感兴趣');
    if (/历史|文化|博物馆|古迹/.test(text)) add('interest_culture', '偏好历史文化');
    if (/轮渡|游轮|坐船|邮轮/.test(text)) add('transport_pref', '偏好水上交通');
    if (/慢|休闲|轻松|不赶/.test(text)) add('pace', '偏好慢节奏');
    saveMemories(list.slice(-40));
  }

  function composeFullReply(intro, result) {
    const parts = [intro || '行程已生成。'];
    const transport = result.transport;
    const itinerary = result.itinerary;
    const weather = result.weather;
    const culture = result.culture;

    if (transport && transport.routes) {
      parts.push('\n【交通方案】');
      transport.routes.slice(0, 4).forEach((r, i) => {
        parts.push(
          `${i + 1}. ${r.title}｜${r.timeText}｜${r.costText}｜换乘${r.transfers}`
        );
      });
      if (transport.recommend) parts.push('推荐：' + transport.recommend);
    }

    if (itinerary) {
      parts.push('\n【行程规划】');
      parts.push(itinerary.overview || '');
      const hotel = itinerary.hotels || {};
      if (hotel.name) {
        parts.push(
          `酒店：${hotel.name}（${hotel.area || ''}${hotel.stars || ''}星 · ${hotel.room_type || '标准间'}）· ¥${hotel.price}/晚 × ${hotel.nights}晚 = ¥${hotel.total}`
        );
      }
      const budget = itinerary.budget || {};
      if (budget.total != null) {
        parts.push(
          `预算合计：¥${budget.total}（酒店¥${budget.hotel} + 餐饮¥${budget.food} + 市内交通¥${budget.transport} + 门票¥${budget.attractions}）`
        );
      }
      (itinerary.daily || []).forEach((day) => {
        parts.push(`D${day.day} ${day.date} · ${day.theme} · ¥${day.budget}`);
        const line = (day.entries || [])
          .map((e) => `${e.time} ${e.emoji || ''}${e.title}`)
          .join(' ｜ ');
        parts.push('  ' + line);
      });
    }

    const opts = (itinerary && itinerary.hotel_options) || [];
    if (opts.length) {
      parts.push('\n【酒店信息】');
      opts.forEach((h) => {
        parts.push(
          `- [${h.tierLabel || h.tier}] ${h.name}｜${h.area || ''}${h.stars || ''}星｜${h.room_type || ''}｜¥${h.price}/晚 × ${h.nights}晚 ≈ ¥${h.total_estimated}｜${h.desc || ''}`
        );
      });
    }

    if (weather) {
      parts.push('\n【天气穿搭】');
      parts.push(weather.summary || '');
      const band = weather.band || {};
      if (band.label) {
        parts.push(`穿搭档位：${band.emoji || ''}${band.label} — ${band.summary || ''}`);
        (band.outfits || []).slice(0, 4).forEach((o) => parts.push('  · ' + o));
        if (band.tip) parts.push('  提示：' + band.tip);
      }
      (weather.gear || []).slice(0, 5).forEach((g) => {
        if (typeof g === 'object') parts.push(`装备：${g.emoji || ''}${g.item}（${g.why || ''}）`);
        else parts.push('装备：' + g);
      });
    }

    if (culture) {
      parts.push('\n【历史文化】');
      if (culture.narrative) parts.push(culture.narrative);
      else if (culture.history) parts.push(culture.history);
      (culture.stories || []).slice(0, 2).forEach((s) => parts.push('· ' + s));
      (culture.topAttractions || []).slice(0, 3).forEach((a) => {
        const story = (a.story || '').slice(0, 80);
        parts.push(`· ${a.name}：${story}`);
      });
      if (culture.figures && culture.figures.length) {
        parts.push('相关人物：' + culture.figures.slice(0, 5).join('、'));
      }
      if (culture.customs) parts.push('民俗：' + culture.customs);
    }

    return parts.filter((p) => p != null && String(p).trim() !== '').join('\n');
  }

  function runTravelSync(text) {
    const today = new Date();
    const parsed = T.parse.parseQuery(text, today);
    const notes = parsed.notes || [];
    if (!parsed.departure || !parsed.destination) {
      return {
        ok: false,
        error: '未能识别出发地/目的地，试试：从北京到杭州，玩3天',
        notes,
      };
    }
    if (parsed.departure.id === parsed.destination.id) {
      return { ok: false, error: '出发地与目的地相同', notes };
    }
    const result = T.agent.run(text, { today });
    if (!result.ok) return result;
    const intro =
      result.intro ||
      `已为你规划 ${parsed.departure.name} → ${parsed.destination.name} 的出行方案。`;
    const full = composeFullReply(intro, result);
    return {
      ...result,
      intro: full,
      mode: 'rule',
      parsed: {
        departure: parsed.departure.name,
        destination: parsed.destination.name,
        date: result.parsed && result.parsed.date,
        days: parsed.days,
        budget: parsed.budget,
        notes,
      },
    };
  }

  /** Online DeepSeek path (plan-execute). Falls back to rule engines. */
  async function runTravel(text) {
    const cfg = llmConfig();
    if (isOnlineMode() && T.agent.runAsync) {
      try {
        const out = await T.agent.runAsync(text, {
          llmConfig: cfg,
          today: new Date()
        });
        if (out && out.ok) {
          const intro = out.intro || '已生成在线智能方案。';
          const full = intro.includes('【') ? intro : composeFullReply(intro, out);
          return {
            ...out,
            intro: full,
            mode: out.mode === 'llm' ? 'llm' : (out.mode || 'llm'),
            llmModel: cfg.model,
            parsed: out.parsed || runTravelSync(text).parsed
          };
        }
      } catch (e) {
        console.warn('DeepSeek online failed, fallback rule', e);
      }
    }
    return runTravelSync(text);
  }

  /* ---------- state ---------- */
  const state = {
    sessionId: '',
    messages: [],
    result: {},
    loading: false,
    tab: 'chat',
    planTab: 'overview',
  };

  function currentSession() {
    return loadSessions().find((s) => s.id === state.sessionId) || null;
  }

  function ensureSession() {
    if (state.sessionId) return state.sessionId;
    const id = uid();
    const list = loadSessions();
    list.unshift({
      id,
      title: '新的旅行会话',
      updatedAt: Date.now(),
      messages: [],
      result: null,
    });
    saveSessions(list);
    state.sessionId = id;
    return id;
  }

  function persist() {
    const list = loadSessions();
    const i = list.findIndex((s) => s.id === state.sessionId);
    const rec = {
      id: state.sessionId,
      title:
        (state.result &&
          state.result.parsed &&
          `${state.result.parsed.departure || ''}→${state.result.parsed.destination || ''}`) ||
        '旅行会话',
      updatedAt: Date.now(),
      messages: state.messages,
      result: state.result,
    };
    if (i >= 0) list[i] = rec;
    else list.unshift(rec);
    saveSessions(list.slice(0, 50));
  }

  /* ---------- render helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderMessages() {
    const box = document.getElementById('chatList');
    if (!state.messages.length) {
      box.innerHTML = `
        <div class="welcome">
          <h2>离线旅行助手</h2>
          <p>完整功能：交通 · 行程 · 酒店 · 天气穿搭 · 历史文化。无需联网，数据与引擎均在本地。</p>
          <div class="chips">
            <button class="chip" data-ex="从北京到杭州，12月20日出发，玩3天">北京→杭州 3天</button>
            <button class="chip" data-ex="从上海到三亚，玩4天，豪华一点">上海→三亚 豪华</button>
            <button class="chip" data-ex="从成都到大理，玩4天，经济出行">成都→大理 经济</button>
            <button class="chip" data-ex="从北京到哈尔滨，春节出发，玩5天">北京→哈尔滨 5天</button>
            <button class="chip" data-ex="从苏州到杭州，玩2天">苏州→杭州 2天</button>
          </div>
        </div>`;
      box.querySelectorAll('.chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.getElementById('inputText').value = btn.getAttribute('data-ex');
          send();
        });
      });
      return;
    }
    box.innerHTML = state.messages
      .map((m) => {
        const payload = m.payload;
        let extra = '';
        if (payload) {
          extra += renderPayloadCards(payload);
        }
        return `<div class="msg ${m.role}">
          <div class="bubble ${payload ? 'wide' : ''}">
            <div class="msg-text">${esc(m.content)}</div>
            ${extra}
          </div>
        </div>`;
      })
      .join('');
  }

  function renderPayloadCards(p) {
    let h = '<div class="payload">';
    if (p.transport && p.transport.routes) {
      h += '<div class="p-title">🚄 交通</div>';
      p.transport.routes.slice(0, 4).forEach((r) => {
        h += `<div class="p-line"><b>${esc(r.title)}</b><span class="muted">${esc(r.timeText)} · ${esc(r.costText)}</span></div>`;
      });
    }
    if (p.itinerary) {
      h += `<div class="p-title">🗺️ 行程 · ${esc(p.itinerary.city || p.itinerary.cityName)}</div>`;
      (p.itinerary.daily || []).slice(0, 5).forEach((day) => {
        h += `<div class="p-day"><b>D${day.day}</b> ${esc(day.date)} <span class="muted">${esc(day.theme)}</span>`;
        (day.entries || []).forEach((e) => {
          h += `<div class="p-line">${esc(e.time)} ${esc(e.emoji || '')}${esc(e.title)} <span class="muted">${esc(e.costText || '')}</span></div>`;
        });
        h += '</div>';
      });
    }
    const opts = (p.itinerary && p.itinerary.hotel_options) || p.hotels || [];
    if (Array.isArray(opts) && opts.length) {
      h += '<div class="p-title">🏨 酒店</div>';
      opts.forEach((ht) => {
        h += `<div class="p-line"><span class="tag">${esc(ht.tierLabel || ht.tier)}</span><b>${esc(ht.name)}</b><div class="muted">${esc(ht.area || '')} ${ht.stars || ''}星 · ${esc(ht.room_type || '')} · ¥${ht.price}/晚</div></div>`;
      });
    }
    if (p.weather) {
      const band = p.weather.band || {};
      h += `<div class="p-title">🌤️ 天气 · ${esc(band.emoji || '')}${esc(band.label || '')}</div>`;
      h += `<div class="p-line">${esc(p.weather.summary || '')}</div>`;
    }
    if (p.culture) {
      h += '<div class="p-title">📖 文化</div>';
      h += `<div class="p-line">${esc((p.culture.narrative || p.culture.history || '').slice(0, 160))}</div>`;
    }
    h += '</div>';
    return h;
  }

  function renderPlan() {
    const r = state.result || {};
    const el = document.getElementById('planPanel');
    const tabs = ['overview', 'transport', 'itinerary', 'hotels', 'weather', 'culture'];
    let h = '<div class="tabs">';
    const labels = {
      overview: '总览',
      transport: '交通',
      itinerary: '行程',
      hotels: '酒店',
      weather: '天气',
      culture: '文化',
    };
    tabs.forEach((t) => {
      h += `<button class="tab ${state.planTab === t ? 'on' : ''}" data-tab="${t}">${labels[t]}</button>`;
    });
    h += '</div><div class="plan-body">';

    if (state.planTab === 'overview') {
      h += `<p>${esc((r.intro || '发送需求后生成方案').split('\n')[0])}</p>`;
      if (r.parsed) {
        h += `<div class="meta"><div><span>目的地</span><b>${esc(r.parsed.destination || '-')}</b></div>
        <div><span>天数</span><b>${esc(r.parsed.days || '-')}</b></div>
        <div><span>预算</span><b>${esc(r.parsed.budget || '-')}</b></div>
        <div><span>模式</span><b>离线规则引擎</b></div></div>`;
      }
      h += `<div class="chips"><button class="chip" id="btnShare">🔗 分享方案</button>
      <button class="chip" id="btnExport">导出文本</button></div>`;
    }
    if (state.planTab === 'transport' && r.transport) {
      (r.transport.routes || []).forEach((rt) => {
        h += `<div class="card"><div class="card-h"><b>${esc(rt.title)}</b><span class="muted">${esc(rt.timeText)} · ${esc(rt.costText)}</span></div>`;
        (rt.legs || []).forEach((leg) => {
          h += `<div class="p-line">${esc(leg.emoji || '')}${esc(leg.modeName)} ${esc(leg.name || '')}<div class="muted">${esc(leg.note || '')} · ${esc(leg.timeText)} · ${esc(leg.costText)}</div></div>`;
        });
        h += '</div>';
      });
    }
    if (state.planTab === 'itinerary' && r.itinerary) {
      h += `<p class="muted">${esc(r.itinerary.overview || '')}</p>`;
      (r.itinerary.daily || []).forEach((day) => {
        h += `<div class="card"><div class="card-h"><b>D${day.day}</b> ${esc(day.date)} <span class="tag">${esc(day.theme)}</span><span class="muted">¥${day.budget}</span></div>`;
        (day.entries || []).forEach((e) => {
          h += `<div class="p-line">${esc(e.time)} ${esc(e.emoji || '')}${esc(e.title)}<span class="muted">${esc(e.costText || '')}</span></div>`;
        });
        h += '</div>';
      });
    }
    if (state.planTab === 'hotels') {
      const opts = (r.itinerary && r.itinerary.hotel_options) || [];
      if (!opts.length) h += '<p class="muted">暂无酒店目录</p>';
      opts.forEach((ht) => {
        h += `<div class="card"><div class="card-h"><b>${esc(ht.name)}</b><span class="tag">${esc(ht.tierLabel || ht.tier)}</span></div>
        <div class="muted">${esc(ht.area || '')} · ${ht.stars || ''}星 · ${esc(ht.room_type || '')}</div>
        <div class="mono">¥${ht.price}/晚 × ${ht.nights}晚 ≈ ¥${ht.total_estimated}</div>
        <div class="muted">${esc(ht.desc || '')}</div></div>`;
      });
    }
    if (state.planTab === 'weather' && r.weather) {
      const band = r.weather.band || {};
      h += `<p>${esc(r.weather.summary || '')}</p>`;
      h += `<div class="card"><div class="card-h">${esc(band.emoji || '')} ${esc(band.label || '')} · ${esc(band.summary || '')}</div>`;
      (band.outfits || []).forEach((o) => {
        h += `<div class="p-line">${esc(o)}</div>`;
      });
      h += '</div>';
      (r.weather.gear || []).forEach((g) => {
        const item = typeof g === 'object' ? `${g.emoji || ''}${g.item} — ${g.why || ''}` : g;
        h += `<div class="p-line muted">${esc(item)}</div>`;
      });
    }
    if (state.planTab === 'culture' && r.culture) {
      h += `<p>${esc(r.culture.narrative || r.culture.history || '')}</p>`;
      (r.culture.stories || []).forEach((s) => {
        h += `<div class="card">📖 ${esc(s)}</div>`;
      });
      (r.culture.topAttractions || []).forEach((a) => {
        h += `<div class="card"><b>${esc(a.name)}</b><div class="muted">${esc(a.story || a.desc || '')}</div></div>`;
      });
    }
    h += '</div>';
    el.innerHTML = h;
    el.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.planTab = btn.getAttribute('data-tab');
        renderPlan();
      });
    });
    const share = document.getElementById('btnShare');
    if (share) share.addEventListener('click', doShare);
    const exp = document.getElementById('btnExport');
    if (exp) exp.addEventListener('click', doExport);
  }

  function renderHistory() {
    const list = loadSessions();
    const el = document.getElementById('historyList');
    if (!list.length) {
      el.innerHTML = '<p class="muted">暂无历史会话</p>';
      return;
    }
    el.innerHTML = list
      .map(
        (s) => `<div class="hist-item ${s.id === state.sessionId ? 'on' : ''}" data-id="${s.id}">
        <div class="hist-title">${esc(s.title)}</div>
        <div class="muted small">${new Date(s.updatedAt).toLocaleString()}</div>
      </div>`
      )
      .join('');
    el.querySelectorAll('.hist-item').forEach((node) => {
      node.addEventListener('click', () => openSession(node.getAttribute('data-id')));
    });
  }

  function renderMemory() {
    const mems = loadMemories();
    const el = document.getElementById('memList');
    if (!mems.length) {
      el.innerHTML = '<p class="muted">长期记忆为空（会自动从对话抽取偏好）</p>';
      return;
    }
    el.innerHTML = mems
      .slice()
      .reverse()
      .slice(0, 8)
      .map((m) => `<div class="fact"><span class="tag">${esc(m.kind)}</span>${esc(m.content)}</div>`)
      .join('');
    const wm = document.getElementById('wmBox');
    const r = state.result || {};
    const parsed = r.parsed || {};
    wm.textContent = parsed.destination
      ? `当前：${parsed.departure || ''} → ${parsed.destination} · ${parsed.days || ''}天 · ${parsed.budget || ''}`
      : '暂无工作记忆';
  }

  function renderAll() {
    renderMessages();
    renderPlan();
    renderHistory();
    renderMemory();
  }

  /* ---------- actions ---------- */
  function send() {
    const input = document.getElementById('inputText');
    const text = (input.value || '').trim();
    if (!text || state.loading) return;
    ensureSession();
    state.messages.push({ role: 'user', content: text });
    input.value = '';
    state.loading = true;
    renderMessages();
    document.getElementById('loading').hidden = false;
    const loadingEl = document.getElementById('loading');
    loadingEl.textContent = isOnlineMode()
      ? `DeepSeek ${llmConfig().model} 在线推理中…`
      : '本地引擎规划中…';

    Promise.resolve()
      .then(() => runTravel(text))
      .then((out) => {
        state.loading = false;
        loadingEl.hidden = true;
        if (!out.ok) {
          state.messages.push({ role: 'assistant', content: out.error || '规划失败', payload: null });
        } else {
          learnPrefs(text);
          state.result = out;
          state.messages.push({
            role: 'assistant',
            content: out.intro,
            payload: {
              transport: out.transport,
              itinerary: out.itinerary,
              weather: out.weather,
              culture: out.culture,
              hotels: out.itinerary && out.itinerary.hotel_options,
              mode: out.mode
            },
          });
          state.planTab = 'itinerary';
        }
        persist();
        renderAll();
        const box = document.getElementById('chatList');
        box.scrollTop = box.scrollHeight;
      })
      .catch((e) => {
        state.loading = false;
        loadingEl.hidden = true;
        state.messages.push({ role: 'assistant', content: '出错：' + (e && e.message), payload: null });
        persist();
        renderAll();
      });
  }

  function sendForm() {
    const from = document.getElementById('from').value || document.getElementById('fromText').value;
    const to = document.getElementById('to').value || document.getElementById('toText').value;
    const date = document.getElementById('date').value;
    const days = document.getElementById('days').value;
    const budget = document.getElementById('budget').value;
    const bm = { budget: '经济', comfort: '舒适', luxury: '豪华' };
    let t = `从${from || '北京'}到${to || '杭州'}`;
    if (date) t += `，${date}出发`;
    t += `，玩${days}天，${bm[budget] || '舒适'}档`;
    document.getElementById('inputText').value = t;
    send();
  }

  function openSession(id) {
    const s = loadSessions().find((x) => x.id === id);
    if (!s) return;
    state.sessionId = id;
    state.messages = s.messages || [];
    state.result = s.result || {};
    state.tab = 'chat';
    setTab('chat');
    renderAll();
  }

  function newSession() {
    state.sessionId = '';
    state.messages = [];
    state.result = {};
    ensureSession();
    renderAll();
    setTab('chat');
  }

  function shareText() {
    return state.messages
      .filter((m) => m.role === 'assistant')
      .map((m) => m.content)
      .join('\n\n----\n\n');
  }

  function doShare() {
    const text = shareText() || (state.result && state.result.intro) || '旅行方案';
    const payload = {
      title: (state.result && state.result.parsed && `${state.result.parsed.departure}→${state.result.parsed.destination}`) || '旅行方案',
      intro: text,
      result: state.result,
      sharedAt: Date.now(),
    };
    LS.set('ta_last_share', payload);
    const url = location.href.split('#')[0] + '#share=' + state.sessionId;
    if (navigator.share) {
      navigator
        .share({ title: payload.title, text: text.slice(0, 500), url })
        .catch(() => copyText(url + '\n\n' + text.slice(0, 2000)));
    } else {
      copyText(text + '\n\n（分享标识 ' + state.sessionId + '）');
    }
  }

  function doExport() {
    const text = shareText();
    if (!text) return;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'travel-plan.txt';
    a.click();
  }

  function copyText(t) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(t).then(() => toast('已复制分享内容'));
    } else {
      const ta = document.createElement('textarea');
      ta.value = t;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      toast('已复制分享内容');
    }
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      el.hidden = true;
    }, 2200);
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-nav') === tab);
    });
    document.getElementById('view-chat').hidden = tab !== 'chat';
    document.getElementById('view-plan').hidden = tab !== 'plan';
    document.getElementById('view-history').hidden = tab !== 'history';
    document.getElementById('view-more').hidden = tab !== 'more';
  }

  function fillCities() {
    const cities = T.cities.map((c) => c.name);
    const dl = document.getElementById('cityList');
    dl.innerHTML = cities.map((n) => `<option value="${esc(n)}"></option>`).join('');
  }

  function init() {
    fillCities();
    const d = new Date();
    d.setDate(d.getDate() + 7);
    document.getElementById('date').value = d.toISOString().slice(0, 10);

    document.getElementById('btnSend').addEventListener('click', send);
    document.getElementById('btnGo').addEventListener('click', sendForm);
    document.getElementById('inputText').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') send();
    });
    document.getElementById('btnNew').addEventListener('click', newSession);
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.addEventListener('click', () => setTab(b.getAttribute('data-nav')));
    });
    document.getElementById('btnClearMem').addEventListener('click', () => {
      saveMemories([]);
      renderMemory();
      toast('已清空长期记忆');
    });
    document.getElementById('btnAbout').addEventListener('click', () => {
      const cfg = llmConfig();
      toast(
        isOnlineMode()
          ? `在线推理：DeepSeek ${cfg.model}`
          : '当前离线规则引擎 · 30城数据'
      );
    });
    document.getElementById('btnLLM').addEventListener('click', () => {
      const cur = llmConfig();
      const nextEnabled = cur.enabled === false;
      setLLMConfig({ ...cur, enabled: nextEnabled });
      toast(nextEnabled ? '已开启 DeepSeek 在线推理' : '已切换离线规则引擎');
      updateLLMBadge();
    });

    function updateLLMBadge() {
      const el = document.getElementById('llmBadge');
      if (!el) return;
      const cfg = llmConfig();
      if (isOnlineMode()) {
        el.textContent = `DeepSeek ${cfg.model}`;
        el.className = 'llm-badge on';
      } else {
        el.textContent = '离线引擎';
        el.className = 'llm-badge';
      }
    }
    updateLLMBadge();
    window.addEventListener('online', updateLLMBadge);
    window.addEventListener('offline', updateLLMBadge);

    // hash share restore
    const m = location.hash.match(/share=([\w-]+)/);
    if (m) {
      const s = loadSessions().find((x) => x.id === m[1]);
      if (s) openSession(m[1]);
      else toast('未找到本地分享会话');
    } else {
      ensureSession();
      renderAll();
    }
    setTab('chat');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
