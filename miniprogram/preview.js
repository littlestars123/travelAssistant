/* WeChat miniprogram UI — browser preview (mirrors miniprogram pages) */
(function () {
  'use strict';
  var T = window.TravelOffline;
  if (!T) {
    document.body.innerHTML = '<p style="padding:24px">请先 node scripts/build-mobile-bundle.js</p>';
    return;
  }

  var BUILTIN_LLM = {
    enabled: true,
    baseURL: 'https://api.deepseek.com/v1',
    apiKey: 'tp-ca7cb9kv6eb01xsyvvtuyb0mf2p3k27g8ef1c10ln102jb6n',
    model: 'deepseek-flash',
    temperature: 0.4,
    timeoutMs: 60000
  };

  var LS = {
    get: function (k, d) {
      try {
        var v = localStorage.getItem(k);
        return v == null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set: function (k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {}
    }
  };

  function llmConfig() {
    var saved = LS.get('wmp_llm_cfg', null);
    if (saved && saved.apiKey) return Object.assign({}, BUILTIN_LLM, saved, { enabled: saved.enabled !== false });
    return Object.assign({}, BUILTIN_LLM);
  }
  function setLLMConfig(cfg) {
    LS.set('wmp_llm_cfg', cfg);
  }
  function isOnlineMode() {
    var cfg = llmConfig();
    return !!(cfg.enabled && cfg.apiKey && navigator.onLine !== false);
  }

  function composeFullReply(intro, result) {
    var parts = [intro || '行程已生成。'];
    var transport = result.transport,
      itinerary = result.itinerary,
      weather = result.weather,
      culture = result.culture;
    if (transport && transport.routes) {
      parts.push('\n【交通方案】');
      transport.routes.slice(0, 4).forEach(function (r, i) {
        parts.push(i + 1 + '. ' + r.title + '｜' + r.timeText + '｜' + r.costText + '｜换乘' + r.transfers);
      });
      if (transport.recommend) parts.push('推荐：' + transport.recommend);
    }
    if (itinerary) {
      parts.push('\n【行程规划】');
      parts.push(itinerary.overview || '');
      var hotel = itinerary.hotels || {};
      if (hotel.name) parts.push('酒店：' + hotel.name + ' · ¥' + hotel.price + '/晚 × ' + hotel.nights + '晚');
      (itinerary.daily || []).forEach(function (day) {
        parts.push('D' + day.day + ' ' + day.date + ' · ' + day.theme);
        parts.push(
          '  ' +
            (day.entries || [])
              .map(function (e) {
                return e.time + ' ' + (e.emoji || '') + e.title;
              })
              .join(' ｜ ')
        );
      });
    }
    var opts = (itinerary && itinerary.hotel_options) || [];
    if (opts.length) {
      parts.push('\n【酒店信息】');
      opts.forEach(function (h) {
        parts.push('- [' + (h.tierLabel || h.tier) + '] ' + h.name + '｜¥' + h.price + '/晚');
      });
    }
    if (weather) {
      parts.push('\n【天气穿搭】');
      parts.push(weather.summary || '');
    }
    if (culture) {
      parts.push('\n【历史文化】');
      parts.push(culture.narrative || culture.history || '');
    }
    return parts.join('\n');
  }

  function runLocal(text) {
    var parsed = T.parse.parseQuery(text, new Date());
    if (!parsed.departure || !parsed.destination) return { ok: false, error: '未能识别出发地/目的地' };
    var result = T.agent.run(text, { today: new Date() });
    if (!result.ok) return result;
    return {
      ok: true,
      mode: 'rule',
      intro: composeFullReply(result.intro || '已生成方案。', result),
      transport: result.transport,
      itinerary: result.itinerary,
      weather: result.weather,
      culture: result.culture,
      parsed: {
        departure: parsed.departure.name,
        destination: parsed.destination.name,
        date: result.parsed && result.parsed.date,
        days: parsed.days,
        budget: parsed.budget
      }
    };
  }

  function planTravel(text) {
    var cfg = llmConfig();
    if (isOnlineMode() && T.agent.runAsync) {
      return T.agent
        .runAsync(text, { llmConfig: cfg, today: new Date() })
        .then(function (out) {
          if (!out || !out.ok) return runLocal(text);
          var intro = out.intro || '已生成在线智能方案。';
          return {
            ok: true,
            mode: 'llm',
            intro: intro.indexOf('【') >= 0 ? intro : composeFullReply(intro, out),
            transport: out.transport,
            itinerary: out.itinerary,
            weather: out.weather,
            culture: out.culture,
            parsed: out.parsed || runLocal(text).parsed
          };
        })
        .catch(function () {
          return runLocal(text);
        });
    }
    return Promise.resolve(runLocal(text));
  }

  var state = {
    messages: [],
    result: null,
    planTab: 'overview',
    sessionId: ''
  };
  var TITLES = {
    index: '旅行助手 · 对话',
    plan: '旅行方案',
    history: '历史会话',
    more: '更多'
  };
  var PLAN_TABS = [
    { id: 'overview', label: '总览' },
    { id: 'transport', label: '交通' },
    { id: 'itinerary', label: '行程' },
    { id: 'hotels', label: '酒店' },
    { id: 'weather', label: '天气' },
    { id: 'culture', label: '文化' }
  ];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      el.hidden = true;
    }, 2200);
  }

  function setNav(name) {
    document.getElementById('navTitle').textContent = TITLES[name] || '旅行助手';
    document.querySelectorAll('.tabbar .tab').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-nav') === name);
    });
    document.getElementById('view-index').hidden = name !== 'index';
    document.getElementById('view-plan').hidden = name !== 'plan';
    document.getElementById('view-history').hidden = name !== 'history';
    document.getElementById('view-more').hidden = name !== 'more';
  }

  function renderChat() {
    var box = document.getElementById('chatList');
    if (!state.messages.length) {
      box.innerHTML =
        '<div class="card welcome"><div class="hero-title">规划你的下一段旅程</div>' +
        '<div class="muted">与微信小程序同构的 UI 预览</div><div class="chips">' +
        ['从北京到杭州，12月20日出发，玩3天', '从上海到三亚，玩4天，豪华一点', '从成都到大理，玩4天，经济出行']
          .map(function (t) {
            return '<button class="btn-ghost" data-ex="' + esc(t) + '" type="button">' + esc(t) + '</button>';
          })
          .join('') +
        '</div></div>';
      box.querySelectorAll('[data-ex]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          document.getElementById('inputText').value = btn.getAttribute('data-ex');
          send();
        });
      });
      return;
    }
    box.innerHTML = state.messages
      .map(function (m) {
        var p = m.payload;
        var extra = '';
        if (p) {
          extra += '<div class="payload">';
          if (p.transport && p.transport.routes) {
            extra += '<div class="p-title">🚄 交通</div>';
            p.transport.routes.slice(0, 4).forEach(function (r) {
              extra += '<div class="p-line">' + esc(r.title) + ' · ' + esc(r.timeText) + '</div>';
            });
          }
          if (p.itinerary) {
            extra += '<div class="p-title">🗺️ 行程</div>';
            (p.itinerary.daily || []).forEach(function (day) {
              extra +=
                '<div class="p-day"><b>D' +
                day.day +
                '</b> ' +
                esc(day.date) +
                (day.entries || [])
                  .map(function (e) {
                    return '<div class="p-line muted">' + esc(e.time) + ' ' + esc(e.emoji || '') + esc(e.title) + '</div>';
                  })
                  .join('') +
                '</div>';
            });
          }
          if (p.hotels && p.hotels.length) {
            extra += '<div class="p-title">🏨 酒店</div>';
            p.hotels.forEach(function (h) {
              extra +=
                '<div class="p-line"><span class="tag">' +
                esc(h.tierLabel || h.tier) +
                '</span>' +
                esc(h.name) +
                '</div>';
            });
          }
          if (p.weather) extra += '<div class="p-title">🌤️ 天气</div><div class="p-line">' + esc(p.weather.summary || '') + '</div>';
          if (p.culture)
            extra += '<div class="p-title">📖 文化</div><div class="p-line">' + esc((p.culture.narrative || p.culture.history || '').slice(0, 120)) + '</div>';
          extra += '</div>';
        }
        return (
          '<div class="msg ' +
          m.role +
          '"><div class="bubble ' +
          (p ? 'wide' : '') +
          '"><div class="msg-text">' +
          esc(m.content) +
          '</div>' +
          extra +
          '</div></div>'
        );
      })
      .join('');
  }

  function renderPlan() {
    var tabs = document.getElementById('planTabs');
    tabs.innerHTML = PLAN_TABS.map(function (t) {
      return (
        '<button class="tabx tab ' +
        (state.planTab === t.id ? 'on' : '') +
        '" data-tab="' +
        t.id +
        '" type="button">' +
        t.label +
        '</button>'
      );
    }).join('');
    tabs.querySelectorAll('[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.planTab = btn.getAttribute('data-tab');
        renderPlan();
      });
    });

    var el = document.getElementById('planPanel');
    var r = state.result;
    if (!r) {
      el.innerHTML = '<div class="card"><div class="muted">暂无方案，请先在「对话」生成行程</div></div>';
      return;
    }
    var h = '';
    if (state.planTab === 'overview') {
      h += '<div class="card"><div class="p-title">总览</div><div>' + esc(r.intro || '') + '</div></div>';
    }
    if (state.planTab === 'transport' && r.transport) {
      h += '<div class="card"><div class="p-title">交通方案</div><div class="muted">' + esc(r.transport.recommend || '') + '</div>';
      (r.transport.routes || []).forEach(function (rt) {
        h += '<div class="route"><b>' + esc(rt.title) + '</b><div class="muted">' + esc(rt.timeText) + ' · ' + esc(rt.costText) + '</div></div>';
      });
      h += '</div>';
    }
    if (state.planTab === 'itinerary' && r.itinerary) {
      h += '<div class="card"><div class="p-title">行程</div><div class="muted">' + esc(r.itinerary.overview || '') + '</div></div>';
      (r.itinerary.daily || []).forEach(function (day) {
        h += '<div class="day"><b>D' + day.day + '</b> ' + esc(day.date) + ' ' + esc(day.theme || '');
        (day.entries || []).forEach(function (e) {
          h += '<div class="p-line muted">' + esc(e.time) + ' ' + esc(e.emoji || '') + esc(e.title) + '</div>';
        });
        h += '</div>';
      });
    }
    if (state.planTab === 'hotels') {
      var opts = (r.itinerary && r.itinerary.hotel_options) || [];
      h += '<div class="card"><div class="p-title">酒店信息</div>';
      if (!opts.length) h += '<div class="muted">暂无酒店目录</div>';
      opts.forEach(function (ht) {
        h +=
          '<div class="hotel"><span class="tag">' +
          esc(ht.tierLabel || ht.tier) +
          '</span><b>' +
          esc(ht.name) +
          '</b><div class="muted">' +
          esc(ht.area || '') +
          ' · ' +
          ht.stars +
          '星 · ¥' +
          ht.price +
          '/晚</div></div>';
      });
      h += '</div>';
    }
    if (state.planTab === 'weather' && r.weather) {
      h += '<div class="card"><div class="p-title">天气穿搭</div>' + esc(r.weather.summary || '') + '</div>';
    }
    if (state.planTab === 'culture' && r.culture) {
      h += '<div class="card"><div class="p-title">历史文化</div>' + esc(r.culture.narrative || r.culture.history || '') + '</div>';
    }
    el.innerHTML = h;
  }

  function renderHistory() {
    var list = LS.get('wmp_sessions', []);
    var el = document.getElementById('historyList');
    if (!list.length) {
      el.innerHTML = '<div class="muted">暂无历史会话</div>';
      return;
    }
    el.innerHTML = list
      .map(function (s) {
        return (
          '<div class="p-line" data-id="' +
          s.id +
          '" style="padding:10px 0;border-bottom:1px dashed var(--border)"><b>' +
          esc(s.title) +
          '</b><div class="muted">' +
          new Date(s.updatedAt).toLocaleString() +
          '</div></div>'
        );
      })
      .join('');
    el.querySelectorAll('[data-id]').forEach(function (node) {
      node.addEventListener('click', function () {
        var id = node.getAttribute('data-id');
        var s = LS.get('wmp_sessions', []).find(function (x) {
          return x.id === id;
        });
        if (!s) return;
        state.sessionId = id;
        state.messages = s.messages || [];
        state.result = s.result || null;
        renderChat();
        renderPlan();
        setNav('index');
      });
    });
  }

  function renderMore() {
    var cfg = llmConfig();
    document.getElementById('modelLabel').textContent = cfg.model;
    document.getElementById('onlineState').textContent = isOnlineMode() ? '在线推理中' : '离线规则引擎';
    document.getElementById('onlineState').className = 'pill ' + (isOnlineMode() ? 'on' : 'warn');
    var mems = LS.get('wmp_memories', []);
    document.getElementById('memList').innerHTML = mems.length
      ? mems
          .slice()
          .reverse()
          .slice(0, 8)
          .map(function (m) {
            return '<div class="p-line"><span class="tag">' + esc(m.kind) + '</span>' + esc(m.content) + '</div>';
          })
          .join('')
      : '<div class="muted">长期记忆为空</div>';
    var r = state.result;
    document.getElementById('wmBox').textContent =
      r && r.parsed && r.parsed.destination
        ? '当前：' + r.parsed.departure + ' → ' + r.parsed.destination
        : '暂无工作记忆';
  }

  function learnPrefs(text) {
    var list = LS.get('wmp_memories', []);
    function add(key, content) {
      for (var i = 0; i < list.length; i++) if (list[i].key === key) list[i] = { kind: 'preference', key: key, content: content };
      if (!list.some(function (x) { return x.key === key; })) list.push({ kind: 'preference', key: key, content: content });
    }
    if (/经济|穷游|便宜/.test(text)) add('budget_style', '偏好经济/穷游');
    if (/豪华|奢侈/.test(text)) add('budget_style', '偏好豪华舒适');
    if (/美食|小吃/.test(text)) add('interest_food', '对当地美食感兴趣');
    LS.set('wmp_memories', list.slice(-40));
  }

  function send() {
    var input = document.getElementById('inputText');
    var text = (input.value || '').trim();
    if (!text) return;
    if (!state.sessionId) {
      state.sessionId = 's' + Date.now().toString(36);
    }
    state.messages.push({ role: 'user', content: text });
    input.value = '';
    renderChat();
    var loadingEl = document.getElementById('loading');
    loadingEl.hidden = false;
    loadingEl.textContent = isOnlineMode() ? 'DeepSeek 在线推理中…' : '本地引擎规划中…';

    planTravel(text).then(function (out) {
      loadingEl.hidden = true;
      if (!out.ok) {
        state.messages.push({ role: 'assistant', content: out.error || '规划失败' });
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
            hotels: out.itinerary && out.itinerary.hotel_options
          }
        });
        var list = LS.get('wmp_sessions', []);
        list.unshift({
          id: state.sessionId,
          title: out.parsed ? out.parsed.departure + '→' + out.parsed.destination : '旅行会话',
          updatedAt: Date.now(),
          messages: state.messages,
          result: out
        });
        LS.set('wmp_sessions', list.slice(0, 50));
        state.planTab = 'itinerary';
        renderPlan();
        renderMore();
      }
      renderChat();
    });
  }

  function sendForm() {
    var from = document.getElementById('fromText').value || '北京';
    var to = document.getElementById('toText').value || '杭州';
    var date = document.getElementById('date').value;
    var days = document.getElementById('days').value;
    var budget = document.getElementById('budget').value;
    var bm = { budget: '经济', comfort: '舒适', luxury: '豪华' };
    var t = '从' + from + '到' + to;
    if (date) t += '，' + date + '出发';
    t += '，玩' + days + '天，' + (bm[budget] || '舒适') + '档';
    document.getElementById('inputText').value = t;
    send();
  }

  function init() {
    var cities = T.cities.map(function (c) {
      return c.name;
    });
    document.getElementById('cityList').innerHTML = cities
      .map(function (n) {
        return '<option value="' + esc(n) + '"></option>';
      })
      .join('');
    var d = new Date();
    d.setDate(d.getDate() + 7);
    document.getElementById('date').value = d.toISOString().slice(0, 10);

    document.getElementById('btnSend').addEventListener('click', send);
    document.getElementById('btnGo').addEventListener('click', sendForm);
    document.getElementById('btnSwap').addEventListener('click', function () {
      var a = document.getElementById('fromText');
      var b = document.getElementById('toText');
      var t = a.value;
      a.value = b.value;
      b.value = t;
    });
    document.getElementById('btnNew').addEventListener('click', function () {
      state.messages = [];
      state.result = null;
      state.sessionId = '';
      renderChat();
      renderPlan();
    });
    document.getElementById('btnLLM').addEventListener('click', function () {
      var cfg = llmConfig();
      cfg.enabled = cfg.enabled === false;
      setLLMConfig(cfg);
      document.getElementById('llmBadge').textContent = cfg.enabled ? 'DeepSeek ' + cfg.model : '离线引擎';
      document.getElementById('llmBadge').className = 'pill ' + (cfg.enabled ? 'on' : 'warn');
      renderMore();
      toast(cfg.enabled ? '已开启 DeepSeek 在线推理' : '已切换离线规则引擎');
    });
    document.getElementById('btnToggleLLM').addEventListener('click', function () {
      document.getElementById('btnLLM').click();
    });
    document.getElementById('btnClearMem').addEventListener('click', function () {
      LS.set('wmp_memories', []);
      renderMore();
      toast('已清空长期记忆');
    });
    document.getElementById('inputText').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') send();
    });
    document.querySelectorAll('.tabbar .tab').forEach(function (b) {
      b.addEventListener('click', function () {
        var name = b.getAttribute('data-nav');
        setNav(name);
        if (name === 'history') renderHistory();
        if (name === 'more') renderMore();
        if (name === 'plan') renderPlan();
      });
    });

    renderChat();
    renderPlan();
    setNav('index');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
