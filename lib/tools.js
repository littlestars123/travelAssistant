/**
 * 工具注册表：把本地确定性引擎封装为 LLM 可调用的工具
 * 每个工具：{ name, desc, argsSchema, run(args) -> {ok, data} }
 * 工具执行返回的数据即"事实"，LLM 只负责组织与表达，不负责编造。
 */
'use strict';

const { CITIES, getCity, matchCity } = require('../data');
const { planRoutes } = require('./network');
const { buildItinerary } = require('./itinerary');
const { buildWeather } = require('./weather');
const { buildCulture } = require('./culture');

/** 城市参数解析：接受中文名 / 别名 / 拼音 */
function resolveCity(name) {
  if (!name) return null;
  const direct = getCity(String(name).trim());
  if (direct) return direct;
  const matches = matchCity(String(name).trim());
  return matches.length ? matches[0].city : null;
}

function safe(fn, name) {
  try {
    const data = fn();
    return { ok: true, tool: name, data };
  } catch (e) {
    return { ok: false, tool: name, error: e.message };
  }
}

const TOOLS = [
  {
    name: 'list_cities',
    desc: '列出当前支持的所有旅游城市（名称 + 一句话标签）。当用户提到的城市不在支持列表时，用它给出可选城市。',
    argsSchema: [],
    run: () =>
      safe(() =>
        CITIES.map((c) => ({ name: c.name, tagline: c.tagline, tier: c.tier === 'hub' ? '枢纽' : '城市' }))
      )
  },
  {
    name: 'get_city_profile',
    desc: '获取某城市的简介、特色标签、气候特点、代表性美食与酒店参考。',
    argsSchema: [{ name: 'city', desc: '城市名（中文/拼音/别名）' }],
    run: (args) =>
      safe(() => {
        const c = resolveCity(args && args.city);
        if (!c) throw new Error(`未找到城市「${args && args.city}」，可先调用 list_cities`);
        return {
          name: c.name,
          tagline: c.tagline,
          description: c.description,
          highlights: c.highlights,
          climateNote: c.climate.note,
          foods: c.food.map((f) => `${f.name}：${f.desc}`),
          hotels: c.hotels
        };
      })
  },
  {
    name: 'plan_transport',
    desc: '规划从出发地到目的地的多交通方式路线（高铁/夜车/飞机/轮渡/游轮），返回多条方案（耗时/费用/换乘/分段明细）与推荐语。',
    argsSchema: [
      { name: 'from', desc: '出发地城市名' },
      { name: 'to', desc: '目的地城市名' },
      { name: 'preferSea', desc: '是否优先水上交通（用户提到坐船/游轮时传 true）', optional: true }
    ],
    run: (args) =>
      safe(() => {
        const from = resolveCity(args && args.from);
        const to = resolveCity(args && args.to);
        if (!from) throw new Error(`未找到出发地「${args && args.from}」`);
        if (!to) throw new Error(`未找到目的地「${args && args.to}」`);
        return planRoutes(from.id, to.id, 5, { preferSea: !!args.preferSea });
      })
  },
  {
    name: 'plan_itinerary',
    desc: '为目的地规划逐日行程（时间线：三餐+景点+晚间活动），含门票、美食、酒店、预算。',
    argsSchema: [
      { name: 'city', desc: '目的地城市名' },
      { name: 'date', desc: '出发日期 YYYY-MM-DD' },
      { name: 'days', desc: '游玩天数（1-5）' },
      { name: 'budget', desc: '预算档位 budget/comfort/luxury', optional: true }
    ],
    run: (args) =>
      safe(() => {
        const c = resolveCity(args && args.city);
        if (!c) throw new Error(`未找到城市「${args && args.city}」`);
        const days = Math.min(5, Math.max(1, parseInt(args && args.days, 10) || 3));
        const date = args && args.date ? new Date(args.date + 'T00:00:00') : new Date();
        const budget = ['budget', 'comfort', 'luxury'].includes(args && args.budget) ? args.budget : 'comfort';
        return buildItinerary(c.id, date, days, budget);
      })
  },
  {
    name: 'get_weather_advice',
    desc: '查询目的地出行期间的天气概况（气温区间/降水）与穿搭、装备建议。',
    argsSchema: [
      { name: 'city', desc: '目的地城市名' },
      { name: 'date', desc: '出发日期 YYYY-MM-DD' },
      { name: 'days', desc: '游玩天数', optional: true }
    ],
    run: (args) =>
      safe(() => {
        const c = resolveCity(args && args.city);
        if (!c) throw new Error(`未找到城市「${args && args.city}」`);
        const days = Math.min(5, Math.max(1, parseInt(args && args.days, 10) || 3));
        const date = args && args.date ? new Date(args.date + 'T00:00:00') : new Date();
        const w = buildWeather(c.id, date, days);
        return {
          cityName: w.cityName,
          period: w.period,
          months: w.months,
          summary: w.summary,
          avgTemp: w.avgTemp,
          band: { label: w.band.label, summary: w.band.summary },
          outfits: w.band.outfits,
          gear: w.gear.map((g) => `${g.emoji}${g.item}（${g.why}）`)
        };
      })
  },
  {
    name: 'get_culture_stories',
    desc: '获取某城市的历史、传说故事、必看景点背后的故事、民俗与历史人物。',
    argsSchema: [{ name: 'city', desc: '城市名' }],
    run: (args) =>
      safe(() => {
        const c = resolveCity(args && args.city);
        if (!c) throw new Error(`未找到城市「${args && args.city}」`);
        return buildCulture(c.id);
      })
  }
];

const TOOL_INDEX = new Map(TOOLS.map((t) => [t.name, t]));

/** 调用工具（LLM 传入的参数可能是字符串/对象，统一规整） */
function callTool(name, rawArgs) {
  const tool = TOOL_INDEX.get(name);
  if (!tool) return { ok: false, tool: name, error: `未知工具「${name}」` };
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : { city: rawArgs };
  const res = tool.run(args);
  if (res && !res.tool) res.tool = name; // 兜底：确保结果携带工具名
  return res;
}

/** 给 LLM 看的工具描述（计划阶段） */
function toolDescriptions() {
  return TOOLS.map(
    (t) =>
      `- ${t.name}(${t.argsSchema.map((a) => `${a.name}${a.optional ? '?' : ''}`).join(', ')}): ${t.desc}`
  ).join('\n');
}

module.exports = { TOOLS, callTool, toolDescriptions, resolveCity };
