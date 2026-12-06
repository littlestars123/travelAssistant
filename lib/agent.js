/**
 * 旅游助手智能体编排器
 * 输入自然语言 → 解析 → 四阶段生成：交通路线 / 行程规划 / 天气穿搭 / 历史文化
 *
 * 双模式：
 *  - 规则引擎（run）：确定性解析 + 本地数据
 *  - LLM plan-execute（runAsync）：LLM 制定计划 → 本地工具执行 → LLM 综合增强；
 *    规则解析失败（如目的地不在本地库）时，由 LLM 兜底解析意图并为库外城市生成画像
 */
'use strict';

const { parseQuery } = require('./parse');
const { planRoutes } = require('./network');
const { buildItinerary } = require('./itinerary');
const { buildWeather } = require('./weather');
const { buildCulture } = require('./culture');
const { getCity, allCities } = require('../data');
const { resolveConfig } = require('./llm');

/** 当前智能体实现模式：'rule'（确定性引擎）| 'llm'（LLM plan-execute 增强） */
const MODE = { rule: 'rule', llm: 'llm' };

/** 四阶段生成（数据层公共入口：交通/行程/天气/文化） */
function buildResult(dep, dest, date, days, budget, text) {
  // 阶段1：交通路线（用户提到船运则优先水上方案）
  const preferSea = /轮渡|游轮|轮船|坐船|乘船|邮轮|坐游轮|渡轮/.test(text);
  const transport = planRoutes(dep.id, dest.id, 5, { preferSea });

  // 阶段2：行程规划
  const itinerary = buildItinerary(dest.id, date, days, budget);

  // 阶段3：天气穿搭
  const weather = buildWeather(dest.id, date, days);

  // 阶段4：历史文化
  const culture = buildCulture(dest.id);

  const dateText = `${date.getMonth() + 1}月${date.getDate()}日`;
  const intro =
    `好的！已为你规划 ${dep.name} → ${dest.name} 的出行方案（${dateText}出发，${days}天）。` +
    `${transport.recommend || '先解决交通问题'}；` +
    `${itinerary.overview}当地${weather.band.label}天气${weather.band.summary}；` +
    `最后，别忘了听听${dest.name}的历史文化故事～`;

  return {
    ok: true,
    mode: MODE.rule,
    phases: ['transport', 'itinerary', 'weather', 'culture'],
    intro,
    transport,
    itinerary,
    weather,
    culture,
    suggestions: buildSuggestions(dep.id, dest.id)
  };
}

/**
 * 规则引擎主入口（同步）
 * @param {string} text 用户输入，如 "从北京到杭州，12月20日出发，玩3天"
 */
function run(text, opts = {}) {
  const today = opts.today || new Date();
  const parsed = parseQuery(text, today);

  const result = {
    ok: false,
    phases: [],
    parsed: {
      raw: text,
      departure: parsed.departure ? { id: parsed.departure.id, name: parsed.departure.name } : null,
      destination: parsed.destination ? { id: parsed.destination.id, name: parsed.destination.name } : null,
      date: parsed.date ? formatDate(parsed.date) : null,
      days: parsed.days,
      budget: parsed.budget,
      notes: parsed.notes
    },
    intro: null,
    transport: null,
    itinerary: null,
    weather: null,
    culture: null,
    suggestions: null
  };

  // 校验
  if (!parsed.departure || !parsed.destination) {
    result.parsed.notes.push('缺少出发地或目的地');
    return result;
  }
  if (parsed.departure.id === parsed.destination.id) {
    result.parsed.notes.push('出发地与目的地相同');
    return result;
  }

  const body = buildResult(parsed.departure, parsed.destination, parsed.date, parsed.days, parsed.budget, text);
  return { ...result, ...body };
}

/**
 * 异步入口（LLM 模式统一流程）：
 *  1. 规则引擎先行解析（base）
 *  2. 确保出发地/目的地画像完整：
 *       - 库内完整城市 → 直接使用
 *       - 内置骨架城市（深圳/天津等，景点等为空）→ LLM 生成画像增强
 *       - 完全库外城市 → LLM 意图解析 + 动态生成画像
 *  3. 用最终城市重跑数据层（buildResult）
 *  4. plan-execute 增强（LLM 基于工具真实数据综合输出）
 *  任意环节失败 → 回退规则模式；未配置 LLM → 直接规则模式
 */
async function runAsync(text, opts = {}) {
  const base = run(text, opts);
  const cfg = resolveConfig(opts.llmConfig || {});
  if (!cfg.enabled) return base;

  try {
    const dc = require('./dynamic-city');
    const { runWithLLM } = require('./agent-llm');

    // 意图：规则可解析则直接沿用；否则让 LLM 解析
    let intent;
    if (base.ok) {
      intent = {
        departure: base.parsed.departure.name,
        destination: base.parsed.destination.name,
        date: base.parsed.date,
        days: base.parsed.days,
        budget: base.parsed.budget
      };
    } else {
      intent = await dc.parseIntent(text, cfg);
      if (!intent.departure || !intent.destination) {
        throw new Error('LLM 未能解析出出发地与目的地');
      }
    }

    // 确保城市可用（库外动态生成 / 骨架增强）
    const { dep, dst, cityData } = await dc.ensureCities(intent, cfg);
    if (!dep || !dst || dep.id === dst.id) {
      throw new Error('LLM 解析出的出发地与目的地无效');
    }

    // 日期/天数/预算
    const date = base.ok
      ? new Date(base.parsed.date + 'T00:00:00')
      : intent.date && !isNaN(new Date(intent.date).getTime())
        ? new Date(intent.date)
        : new Date();
    const days = base.ok ? base.parsed.days : intent.days;
    const budget = base.ok ? base.parsed.budget : intent.budget;

    // 用最终城市重跑数据层（骨架城市被增强后内容更丰富）
    const rebuilt = buildResult(dep, dst, date, days, budget, text);
    rebuilt.mode = MODE.llm;
    rebuilt.parsed = {
      raw: text,
      departure: { id: dep.id, name: dep.name },
      destination: { id: dst.id, name: dst.name },
      date: formatDate(date),
      days,
      budget,
      notes: [
        ...(base.parsed.notes || []).filter((n) => !n.includes('缺少出发地') && !n.includes('暂未收录')),
        ...cityData.map((c) => `「${c.name}」的景点等资料由 LLM 生成（${c.source}），数据为估算，出行前建议核实`)
      ]
    };
    rebuilt.llm = {
      model: cfg.model,
      intent,
      cityData,
      intentOverridden: !base.ok,
      usage: 0,
      note: base.ok
        ? '已用 LLM 补全城市画像后生成方案'
        : '规则引擎未收录出发地/目的地，已由 LLM 兜底解析意图并生成城市资料'
    };

    // plan-execute 增强（LLM 基于真实工具数据综合输出）
    const enhanced = await runWithLLM(rebuilt, text, cfg);
    if (enhanced.llm) enhanced.llm.cityData = cityData;
    return enhanced;
  } catch (e) {
    console.error('[agent-llm] LLM 流程失败，回退规则模式:', e.message);
    return { ...base, mode: MODE.rule, llmError: String(e.message) };
  }
}

/** 为前端提供可点击的后续建议 */
function buildSuggestions(depId, destId) {
  const dep = getCity(depId);
  const dest = getCity(destId);
  return [
    { label: `换成经济/豪华档重排`, text: `从${dep.name}到${dest.name}，3天，按豪华标准规划` },
    { label: `加长到5天行程`, text: `从${dep.name}到${dest.name}，5天，慢慢玩` },
    { label: `换个目的地`, text: `从${dep.name}出发，帮我推荐几个热门目的地` }
  ];
}

function formatDate(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

module.exports = { run, runAsync, allCities };
