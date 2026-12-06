/**
 * LLM plan-execute 智能体循环
 *
 * 流程：
 *  ① PLAN      —— LLM 分析需求，输出执行计划（意图 + 工具调用步骤）
 *  ② EXECUTE   —— 本地工具按计划执行（数据真实、格式稳定）
 *  ③ SUMMARIZE —— LLM 基于工具真实结果输出结构化增强（开场总结/推荐/每日提示/故事）
 *  ④ MERGE     —— 结构字段以工具数据为准，仅覆盖描述性字段；任何失败由上层回退规则模式
 */
'use strict';

const { chatComplete, extractJson } = require('./llm');
const { callTool, toolDescriptions, resolveCity } = require('./tools');
const { getCity } = require('../data');

const SYSTEM_PROMPT = `你是「旅行助手」智能体的规划大脑，一位专业的旅行规划专家。
你使用一组本地工具获取真实数据（路线/行程/天气/文化），你的职责是：理解用户需求、制定执行计划、基于工具返回的真实数据组织最终回答。
铁律：禁止编造工具未提供的数据（价格、车次、景点、气温等一律以工具结果为准）。`;

function buildPlanPrompt(text) {
  return `用户需求：${text}

请完成两件事：
1) 理解并提取用户意图（出发地、目的地、日期、天数、预算）
2) 制定执行计划：选择要调用的工具及参数（不必全部调用，够用即可）

可用工具：
${toolDescriptions()}

必须严格输出如下 JSON（不要输出任何其他内容）：
{
  "analysis": "一句话分析用户需求",
  "intent": {
    "departure": "出发地城市名（规范中文名；无法确定时为 null）",
    "destination": "目的地城市名（无法确定时为 null）",
    "date": "出发日期 YYYY-MM-DD（无法确定时为 null）",
    "days": 3,
    "budget": "comfort"
  },
  "steps": [
    { "tool": "工具名", "args": { "参数名": "值" }, "purpose": "本步目的" }
  ]
}
注意：steps 中的工具必须来自可用工具列表，args 必须匹配工具参数名。`;
}

function buildSummarizePrompt(text, factSheet) {
  return `以下是规划执行后各工具返回的【真实数据】（JSON 摘要）：

${factSheet}

用户原始需求：${text}

请基于以上真实数据生成最终增强结果。规则：
1. 数据一律以工具结果为准，禁止编造工具未提供的价格、车次、景点、气温等信息。
2. 你负责：提炼亮点、给出个性化建议、把数据组织成自然亲切的中文表达。
3. 只输出如下 JSON（不要输出任何其他内容）：
{
  "intro": "开场总结（2-3句话，自然亲切，概括交通、行程、天气与文化要点）",
  "transportNote": "交通选择建议（一句话，可选，可为空字符串）",
  "dayTips": [{"day": 1, "tip": "当天行程的一句话实用提示（可选，最多3条）"}],
  "outfitNote": "穿搭或装备补充提示（一句话，可选）",
  "stories": ["基于当地文化与景点故事加工出的1-2段更生动的故事或旅行随笔（可选）"],
  "suggestions": [{"label": "按钮文字", "text": "完整的查询文本，用于继续对话"}]
}`;
}

/** 把工具结果压缩成给 LLM 的事实摘要（控制 token） */
function buildFactSheet(toolResults) {
  const lines = [];
  for (const r of toolResults) {
    if (!r.ok) {
      lines.push(`[${r.tool}] 执行失败：${r.error}`);
      continue;
    }
    const d = r.data;
    switch (r.tool) {
      case 'list_cities':
        lines.push(`[list_cities] 支持城市(${d.length})：${d.map((c) => c.name).slice(0, 20).join('、')}`);
        break;
      case 'get_city_profile':
        lines.push(`[get_city_profile] ${d.name}：${d.tagline}。简介：${d.description} 特色：${d.highlights.join('、')} 气候：${d.climateNote}`);
        break;
      case 'plan_transport':
        lines.push(
          `[plan_transport] 共${d.routes.length}个方案：` +
            d.routes.map((r) => `${r.title}(${r.timeText}, ${r.costText}, 换乘${r.transfers}次)`).join('；') +
            (d.recommend ? ` 推荐语：${d.recommend}` : '')
        );
        break;
      case 'plan_itinerary':
        lines.push(
          `[plan_itinerary] ${d.overview} 酒店：${d.hotels.name}(${d.hotels.price}元/晚×${d.hotels.nights}晚) ` +
            d.daily.map((day) => `第${day.day}天(${day.date},${day.theme})：${day.entries.map((e) => `${e.time}${e.title}`).join('→')}`).join(' ')
        );
        break;
      case 'get_weather_advice':
        lines.push(`[get_weather_advice] ${d.summary} 穿搭档：${d.band.label}(${d.band.summary}) 装备：${d.gear.join('、')}`);
        break;
      case 'get_culture_stories':
        lines.push(
          `[get_culture_stories] 历史：${d.history.slice(0, 120)}… 故事：${(d.stories || []).join('；').slice(0, 200)} 景点故事：${d.topAttractions.map((a) => `${a.name}(${a.story.slice(0, 60)}…)`).join('；')}`
        );
        break;
      default:
        lines.push(`[${r.tool}] ${JSON.stringify(d).slice(0, 300)}`);
    }
  }
  return lines.join('\n');
}

/** 主入口：以 base（规则结果）为底，叠加 LLM plan-execute 增强 */
async function runWithLLM(base, text, cfg) {
  const plan = await planPhase(text, cfg);
  const toolResults = await executePhase(plan.steps);
  const sum = await summarizePhase(text, buildFactSheet(toolResults), cfg);
  return mergeInto(base, plan, sum.enhanced, toolResults, cfg, plan.usage + sum.usage);
}

/* ---------- ① PLAN ---------- */
async function planPhase(text, cfg) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildPlanPrompt(text) }
  ];
  const raw = await chatWithJsonRetry(messages, cfg);
  const plan = extractJson(raw.content);
  if (!plan || !Array.isArray(plan.steps)) {
    throw new Error('LLM 未返回有效执行计划');
  }
  // 过滤非法工具，保证执行安全
  plan.steps = plan.steps.filter((s) => s && typeof s.tool === 'string');
  return {
    analysis: plan.analysis || '',
    intent: plan.intent || null,
    steps: plan.steps,
    usage: (raw.usage && raw.usage.total_tokens) || 0
  };
}

/* ---------- ② EXECUTE ---------- */
async function executePhase(steps) {
  const results = [];
  for (const step of steps) {
    // 顺序执行（尊重 LLM 编排的顺序语义）
    results.push(callTool(step.tool, step.args));
  }
  return results;
}

/* ---------- ③ SUMMARIZE ---------- */
async function summarizePhase(text, factSheet, cfg) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildSummarizePrompt(text, factSheet) }
  ];
  const raw = await chatWithJsonRetry(messages, cfg);
  const enhanced = extractJson(raw.content);
  if (!enhanced || typeof enhanced !== 'object') {
    return { enhanced: {}, usage: (raw.usage && raw.usage.total_tokens) || 0 }; // 综合失败不致命：保留规则输出
  }
  return { enhanced, usage: (raw.usage && raw.usage.total_tokens) || 0 };
}

/** 部分服务不支持 response_format=json_object，失败时去掉重试一次 */
async function chatWithJsonRetry(messages, cfg) {
  try {
    return await chatComplete({ config: cfg, messages, jsonMode: true, temperature: 0.3 });
  } catch (e) {
    if (/response_format|json_object|400|422/i.test(String(e.message))) {
      return await chatComplete({ config: cfg, messages, jsonMode: false, temperature: 0.3 });
    }
    throw e;
  }
}

/* ---------- ④ MERGE ---------- */
function mergeInto(base, plan, enhanced, toolResults, cfg, totalTokens = 0) {
  const out = { ...base, mode: 'llm' };

  // LLM 意图覆盖（仅在解析出合法且不同的城市时）
  const intent = plan.intent;
  if (intent && intent.departure && intent.destination) {
    const dep = resolveCity(intent.departure);
    const dst = resolveCity(intent.destination);
    if (dep && dst && dep.id !== dst.id) {
      out.parsed = {
        ...out.parsed,
        departure: { id: dep.id, name: dep.name },
        destination: { id: dst.id, name: dst.name },
        days: Math.min(5, Math.max(1, parseInt(intent.days, 10) || out.parsed.days)),
        budget: ['budget', 'comfort', 'luxury'].includes(intent.budget) ? intent.budget : out.parsed.budget
      };
      const d = intent.date ? new Date(intent.date + 'T00:00:00') : null;
      if (d && !isNaN(d.getTime())) out.parsed.date = formatDate(d);
      out._intentOverridden = true;
    }
  }

  // 描述性字段增强（结构字段一律以工具数据为准）
  if (typeof enhanced.intro === 'string' && enhanced.intro.trim()) out.intro = enhanced.intro.trim();
  if (out.transport && typeof enhanced.transportNote === 'string' && enhanced.transportNote.trim()) {
    out.transport.llmNote = enhanced.transportNote.trim();
  }
  if (out.itinerary && Array.isArray(enhanced.dayTips)) {
    const tips = enhanced.dayTips.filter((t) => t && t.day && t.tip);
    for (const t of tips) {
      const day = out.itinerary.daily.find((d) => d.day === Number(t.day));
      if (day) day.llmTip = String(t.tip);
    }
  }
  if (out.weather && typeof enhanced.outfitNote === 'string' && enhanced.outfitNote.trim()) {
    out.weather.llmNote = enhanced.outfitNote.trim();
  }
  if (out.culture && Array.isArray(enhanced.stories) && enhanced.stories.length) {
    out.culture.llmStories = enhanced.stories.map((s) => String(s)).filter(Boolean);
  }
  if (Array.isArray(enhanced.suggestions) && enhanced.suggestions.length) {
    const valid = enhanced.suggestions.filter((s) => s && s.label && s.text);
    if (valid.length) out.suggestions = valid;
  }

  // 智能体过程记录
  out.llm = {
    model: cfg.model,
    analysis: plan.analysis || '',
    intent: plan.intent || null,
    plan: (plan.steps || []).map((s, i) => ({
      step: i + 1,
      tool: s.tool,
      args: s.args || {},
      purpose: s.purpose || '',
      result: toolResults[i] ? (toolResults[i].ok ? '成功' : `失败：${toolResults[i].error}`) : '未执行'
    })),
    intentOverridden: !!out._intentOverridden,
    usage: totalTokens
  };
  delete out._intentOverridden;
  return out;
}

function formatDate(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

module.exports = { runWithLLM };
