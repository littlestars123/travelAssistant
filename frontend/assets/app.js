/* Travel Agent frontend */
const { createApp, ref, reactive, computed, nextTick, onMounted } = Vue;

const PRESETS = {
  deepseek: { baseURL: 'https://api.deepseek.com/v1', model: 'deepseek-flash' },
  openai: { baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  ollama: { baseURL: 'http://127.0.0.1:11434/v1', model: 'qwen2.5' },
  moonshot: { baseURL: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
};

// Built-in DeepSeek online inference (same token as mobile APK)
const BUILTIN_DEEPSEEK = {
  enabled: true,
  baseURL: 'https://api.deepseek.com/v1',
  apiKey: 'tp-ca7cb9kv6eb01xsyvvtuyb0mf2p3k27g8ef1c10ln102jb6n',
  model: 'deepseek-flash',
  preset: 'deepseek'
};

createApp({
  setup() {
    const messages = ref([]);
    const loading = ref(false);
    const text = ref('');
    const sessionId = ref('');
    const sessions = ref([]);
    const cities = ref([]);
    const result = ref({});
    const agentTrace = ref([]);
    const usage = ref({});
    const memory = ref({ working_memory: {}, long_term: [] });
    const llmEnabled = ref(false);
    const llmNote = ref('');
    const planTab = ref('overview');
    const showSettings = ref(false);
    const cfgStatus = ref('');
    const forceReplan = ref(false);
    const shareTip = ref('');

    const form = reactive({ from: '', to: '', date: '', days: 3, budget: 'comfort' });
    const cfg = reactive({ baseURL: '', apiKey: '', model: '', enabled: true, preset: '' });

    const examples = [
      '从北京到杭州，下周出发，玩3天',
      '从上海到三亚，1月15日出发，玩4天，豪华一点',
      '从成都到大理，玩4天，经济出行',
      '从苏州到杭州，玩2天，舒适档',
      '从北京到哈尔滨，春节出发，玩5天',
    ];

    const planTabs = [
      { id: 'overview', label: '总览' },
      { id: 'transport', label: '交通' },
      { id: 'itinerary', label: '行程' },
      { id: 'hotels', label: '酒店' },
      { id: 'weather', label: '天气' },
      { id: 'culture', label: '文化' },
    ];

    const modeLabel = computed(() => {
      if (result.value.mode === 'llm') return 'LLM 增强';
      if (result.value.mode === 'rule') return '规则引擎';
      return '待规划';
    });
    const modeClass = computed(() => (result.value.mode === 'llm' ? 'ok' : 'warn'));
    const compressBarWidth = computed(() => {
      const saved = Number(usage.value.tokens_saved_estimate || 0);
      const total = Number(usage.value.total_tokens || 0) + saved;
      if (!total) return '8%';
      return Math.min(100, Math.round((saved / total) * 100) || 8) + '%';
    });

    const currentHotelOptions = computed(() => {
      const r = result.value || {};
      if (r.hotels && r.hotels.hotel_options && r.hotels.hotel_options.length) return r.hotels.hotel_options;
      if (r.itinerary && r.itinerary.hotel_options && r.itinerary.hotel_options.length) return r.itinerary.hotel_options;
      const it = r.itinerary;
      if (it && it.hotels) {
        return [{
          tier: it.budgetTier || 'comfort',
          tierLabel: it.budgetTier || 'comfort',
          name: it.hotels.name,
          price: it.hotels.price,
          desc: it.hotels.desc,
          area: it.hotels.area,
          stars: it.hotels.stars,
          room_type: it.hotels.room_type,
          nights: it.hotels.nights,
          total_estimated: it.hotels.total,
        }];
      }
      return [];
    });

    function hotelOptionsFrom(payload) {
      if (!payload) return [];
      if (payload.hotels && payload.hotels.hotel_options) return payload.hotels.hotel_options;
      if (payload.itinerary && payload.itinerary.hotel_options) return payload.itinerary.hotel_options;
      return [];
    }

    function shortVal(v) {
      if (v == null) return '-';
      if (typeof v === 'object') {
        const s = JSON.stringify(v);
        return s.length > 40 ? s.slice(0, 40) + '…' : s;
      }
      return String(v);
    }

    function formatTime(iso) {
      if (!iso) return '';
      try {
        const d = new Date(iso);
        return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      } catch { return iso; }
    }

    function shareUrl() {
      const id = result.value.share_url ? result.value.share_url.split('/').pop() : sessionId.value;
      const path = `/share/${id || sessionId.value}`;
      return window.location.origin + path;
    }

    async function copyShareLink() {
      if (!sessionId.value && !(result.value && result.value.session_id)) {
        messages.value.push({ role: 'assistant', content: '请先生成行程，再分享。' });
        return;
      }
      // prefer server-issued token
      let url = shareUrl();
      try {
        const sid = sessionId.value || result.value.session_id;
        const resp = await fetch('/api/share', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: sid, user_id: 'anonymous' }),
        });
        const data = await resp.json();
        if (data && data.share_url) url = window.location.origin + data.share_url;
      } catch (_) {}
      try {
        await navigator.clipboard.writeText(url);
        messages.value.push({ role: 'assistant', content: `分享链接已复制：${url}` });
      } catch (_) {
        messages.value.push({ role: 'assistant', content: `分享链接：${url}` });
      }
    }

    function openShare() {
      const sid = sessionId.value || result.value.session_id;
      if (!sid) return;
      window.open(`/share/${sid}`, '_blank');
    }

    function loadConfig() {
      const saved = localStorage.getItem('travel_llm_cfg');
      if (saved) {
        try { Object.assign(cfg, JSON.parse(saved)); } catch (_) {}
      } else {
        Object.assign(cfg, BUILTIN_DEEPSEEK);
        localStorage.setItem('travel_llm_cfg', JSON.stringify(cfg));
      }
      // ensure token/model present for out-of-box online inference
      if (!cfg.apiKey) {
        cfg.apiKey = BUILTIN_DEEPSEEK.apiKey;
        if (!cfg.model) cfg.model = BUILTIN_DEEPSEEK.model;
        if (!cfg.baseURL) cfg.baseURL = BUILTIN_DEEPSEEK.baseURL;
        cfg.enabled = true;
        localStorage.setItem('travel_llm_cfg', JSON.stringify(cfg));
      }
      fetch('/api/config').then((r) => r.json()).then((data) => {
        llmEnabled.value = !!(data.llm && data.llm.enabled);
        llmNote.value = (data.llm && data.llm.note) || '';
        if (data.tokens) usage.value = { ...usage.value, ...data.tokens };
      }).catch(() => {});
    }

    function loadCities() {
      fetch('/api/cities').then((r) => r.json()).then((data) => {
        cities.value = data.cities || [];
      }).catch(() => {});
    }

    function loadSessions() {
      fetch('/api/sessions?user_id=anonymous').then((r) => r.json()).then((data) => {
        sessions.value = data.sessions || [];
      }).catch(() => {});
    }

    function openSettings() {
      cfgStatus.value = llmNote.value || '';
      showSettings.value = true;
    }

    function applyPreset() {
      const p = PRESETS[cfg.preset];
      if (!p) return;
      cfg.baseURL = p.baseURL;
      cfg.model = p.model;
    }

    function saveSettings() {
      localStorage.setItem('travel_llm_cfg', JSON.stringify(cfg));
      cfgStatus.value = cfg.enabled ? `已保存：${cfg.model || '自定义模型'}` : '已保存为规则引擎模式';
      llmEnabled.value = !!(cfg.enabled && (cfg.apiKey || cfg.baseURL));
      showSettings.value = false;
    }

    function llmConfigPayload() {
      // Always send DeepSeek defaults so server can run online inference OOB
      const base = {
        enabled: true,
        baseURL: cfg.baseURL || BUILTIN_DEEPSEEK.baseURL,
        apiKey: cfg.apiKey || BUILTIN_DEEPSEEK.apiKey,
        model: cfg.model || BUILTIN_DEEPSEEK.model,
      };
      if (!cfg.enabled) return { ...base, enabled: false };
      return base;
    }

    function useExample(t) {
      text.value = t;
      sendFromText();
    }

    function swapCities() {
      const a = form.from; form.from = form.to; form.to = a;
    }

    function newSession() {
      sessionId.value = '';
      messages.value = [];
      result.value = {};
      agentTrace.value = [];
      memory.value = { working_memory: {}, long_term: [] };
      planTab.value = 'overview';
    }

    function applyResultToPanels(data) {
      result.value = data || {};
      agentTrace.value = (data && data.agent_trace) || [];
      usage.value = (data && data.usage) || {};
      memory.value = (data && data.memory) || memory.value;
      if (data && data.parsed) {
        if (data.parsed.departure && data.parsed.departure.name) form.from = data.parsed.departure.name;
        if (data.parsed.destination && data.parsed.destination.name) form.to = data.parsed.destination.name;
        if (data.parsed.days) form.days = data.parsed.days;
        if (data.parsed.budget) form.budget = data.parsed.budget;
        if (data.parsed.date) form.date = data.parsed.date;
      }
      if (data && data.mode === 'llm') llmEnabled.value = true;
    }

    function payloadFromTripResult(res) {
      if (!res) return null;
      return {
        transport: res.transport,
        itinerary: res.itinerary,
        weather: res.weather,
        culture: res.culture,
        hotels: res.hotels || (res.itinerary && res.itinerary.hotel_options ? { hotel_options: res.itinerary.hotel_options } : null),
        suggestions: res.suggestions,
      };
    }

    function openSession(id) {
      sessionId.value = id;
      fetch(`/api/sessions/${id}`)
        .then((r) => r.json())
        .then((data) => {
          const msgs = data.messages || [];
          messages.value = msgs.map((m) => ({
            role: m.role,
            content: m.content,
            payload: m.payload || (m.meta && m.meta.payload) || null,
          }));
          const trip = data.trip;
          if (trip && trip.result) {
            applyResultToPanels({
              ok: true,
              session_id: id,
              intro: trip.result.response || '',
              transport: trip.result.transport,
              itinerary: trip.result.itinerary,
              weather: trip.result.weather,
              culture: trip.result.culture,
              hotels: trip.result.hotels,
              suggestions: trip.result.suggestions || [],
              parsed: trip.params || {},
              intent: 'create',
              mode: trip.result.mode || 'rule',
              share_url: data.share_url || `/share/${id}`,
            });
          }
          nextTick(scrollChat);
        })
        .catch(() => {});
      fetch(`/api/memory/${id}?user_id=anonymous`)
        .then((r) => r.json())
        .then((data) => {
          memory.value = {
            working_memory: (data.session && safeJson(data.session.working_memory)) || {},
            long_term: data.long_term || [],
          };
        })
        .catch(() => {});
    }

    function reloadHistory() {
      if (!sessionId.value) return;
      openSession(sessionId.value);
    }

    function safeJson(v) {
      if (!v) return {};
      if (typeof v === 'object') return v;
      try { return JSON.parse(v); } catch { return {}; }
    }

    function buildFormText() {
      const dep = form.from || '北京';
      const dst = form.to || '杭州';
      const days = form.days || 3;
      const budgetMap = { budget: '经济', comfort: '舒适', luxury: '豪华' };
      let t = `从${dep}到${dst}`;
      if (form.date) t += `，${form.date}出发`;
      t += `，玩${days}天，${budgetMap[form.budget] || '舒适'}档`;
      return t;
    }

    async function sendFromForm() {
      if (!form.from && !form.to) { form.from = '北京'; form.to = '杭州'; }
      text.value = buildFormText();
      await sendFromText();
    }

    async function sendFromText() {
      const content = (text.value || '').trim();
      if (!content || loading.value) return;
      messages.value.push({ role: 'user', content, payload: null });
      text.value = '';
      loading.value = true;
      nextTick(scrollChat);
      try {
        const resp = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: content,
            session_id: sessionId.value,
            user_id: 'anonymous',
            llm_config: llmConfigPayload(),
            force_replan: forceReplan.value,
          }),
        });
        const data = await resp.json();
        if (data.session_id) sessionId.value = data.session_id;
        const reply = data.intro || data.error || '（无回复）';
        messages.value.push({
          role: 'assistant',
          content: reply,
          payload: {
            transport: data.transport,
            itinerary: data.itinerary,
            weather: data.weather,
            culture: data.culture,
            hotels: data.hotels,
            suggestions: data.suggestions,
          },
        });
        applyResultToPanels(data);
        if (data.itinerary) planTab.value = 'itinerary';
        else if (data.hotels) planTab.value = 'hotels';
        else if (data.transport) planTab.value = 'transport';
        loadSessions();
      } catch (e) {
        messages.value.push({ role: 'assistant', content: '网络或服务错误，请确认后端已启动。', payload: null });
      } finally {
        loading.value = false;
        nextTick(scrollChat);
      }
    }

    async function compactMemory() {
      if (!sessionId.value) return;
      try {
        const r = await fetch(`/api/memory/compact?session_id=${sessionId.value}&user_id=anonymous`, { method: 'POST' });
        const data = await r.json();
        if (data.compress) {
          usage.value = {
            ...usage.value,
            compress_events: (usage.value.compress_events || 0) + 1,
            tokens_saved_estimate: (usage.value.tokens_saved_estimate || 0) + (data.compress.saved_tokens_estimate || 0),
          };
        }
        messages.value.push({
          role: 'assistant',
          content: `已压缩会话上下文：丢弃 ${data.compress.before_count - data.compress.after_count} 条旧消息，估算节省 ${data.compress.saved_tokens_estimate} tokens。`,
          payload: null,
        });
      } catch (e) {
        messages.value.push({ role: 'assistant', content: '压缩失败：' + e.message, payload: null });
      }
    }

    function scrollChat() {
      const el = document.getElementById('chat');
      if (el) el.scrollTop = el.scrollHeight;
    }

    onMounted(() => {
      loadConfig();
      loadCities();
      loadSessions();
      const d = new Date(); d.setDate(d.getDate() + 7);
      form.date = d.toISOString().slice(0, 10);
      // restore session from URL ?session=
      const qs = new URLSearchParams(window.location.search);
      const sid = qs.get('session');
      if (sid) openSession(sid);
    });

    return {
      messages, loading, text, form, cities, examples, sessions, sessionId,
      result, agentTrace, usage, memory, llmEnabled, llmNote,
      modeLabel, modeClass, compressBarWidth,
      planTab, planTabs, showSettings, cfg, cfgStatus, forceReplan,
      currentHotelOptions, hotelOptionsFrom, shareTip,
      shortVal, formatTime, openSettings, applyPreset, saveSettings,
      useExample, swapCities, newSession, openSession, reloadHistory,
      sendFromText, sendFromForm, compactMemory, copyShareLink, openShare,
    };
  },
}).mount('#app');
