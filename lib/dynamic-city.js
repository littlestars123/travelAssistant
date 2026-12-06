/**
 * 动态城市兜底模块：规则引擎解析失败时，用 LLM 补齐城市数据
 *
 * 流程：
 *  1. parseIntent    —— LLM 从用户输入提取意图（出发地/目的地/日期/天数/预算）
 *  2. generateCityProfile —— 库外城市：LLM 生成结构化城市画像（坐标/气候/景点/美食/酒店/文化）
 *  3. mergeCity      —— 与内置骨架合并，保证字段完整（缺失用保守默认）
 *  4. ensureCities   —— 注册动态城市，返回可用的出发/目的地对象
 */
'use strict';

const { getCity, registerDynamicCity, cityVersion } = require('../data');
const { chatComplete, extractJson } = require('./llm');

/* ---------- ① 意图解析 ---------- */
async function parseIntent(text, cfg) {
  const prompt = `你是旅行规划助手。请从用户的出行需求中提取旅行意图，严格输出如下 JSON（不要输出任何其他内容）：
{
  "departure": "出发地城市名（规范简体中文，如“北京”“深圳”；无法确定时为 null）",
  "destination": "目的地城市名（规范简体中文；无法确定时为 null）",
  "date": "出发日期 YYYY-MM-DD（无法确定时为 null）",
  "days": 3,
  "budget": "comfort"
}
用户需求：${text}`;
  const raw = await chatWithJsonRetry(
    [
      { role: 'system', content: '你是旅行规划助手的意图解析器，只输出 JSON。' },
      { role: 'user', content: prompt }
    ],
    cfg
  );
  const intent = extractJson(raw.content);
  if (!intent || typeof intent !== 'object') throw new Error('LLM 未能解析出旅行意图');
  return {
    departure: intent.departure || null,
    destination: intent.destination || null,
    date: intent.date || null,
    days: Math.min(5, Math.max(1, parseInt(intent.days, 10) || 3)),
    budget: ['budget', 'comfort', 'luxury'].includes(intent.budget) ? intent.budget : 'comfort'
  };
}

/* ---------- ② 城市画像生成 ---------- */
const PROFILE_PROMPT = `你是旅行知识专家。用户想去的城市「%CITY%」不在本地数据库中，请提供该城市的核心旅游资料，严格输出如下 JSON（不要输出任何其他内容）：
{
  "pinyin": "拼音",
  "province": "所属省份",
  "coords": [经度, 纬度],
  "tagline": "一句话城市特色",
  "description": "2-3 句城市介绍",
  "highlights": ["3-4 个代表性地标"],
  "climate": {"hi": [12 个数字，1-12 月平均最高温], "lo": [12 个数字，平均最低温], "rain": [12 个数字，各月降水天数], "note": "气候特点一句话"},
  "food": [{"name": "特色美食名", "desc": "一句话描述"}],
  "hotels": {"budget": {"name": "经济型酒店示例", "price": 240, "desc": "一句话"}, "comfort": {"name": "舒适型酒店示例", "price": 480, "desc": "一句话"}, "luxury": {"name": "豪华酒店示例", "price": 1500, "desc": "一句话"}},
  "attractions": [{"name": "景点名", "type": "古迹|自然|博物馆|街区|乐园|地标", "rating": 4.5, "price": 门票价格数字, "hours": 建议游玩小时数, "slot": "morning|afternoon|evening|night|flex", "desc": "一句话简介", "story": "该景点的历史或文化故事 2-3 句"}],
  "culture": {"history": "2-3 句城市历史", "stories": ["2 个传说或轶事"], "customs": "民俗特色一句话", "figures": ["2-3 个历史人物"]}
}
要求：coords 使用真实经纬度；climate 三个数组必须各含 12 个数字；attractions 不少于 6 个、story 务必具体生动；数据尽量真实准确。`;

async function generateCityProfile(name, cfg) {
  const prompt = PROFILE_PROMPT.replace('%CITY%', name);
  const raw = await chatWithJsonRetry(
    [
      { role: 'system', content: '你是旅行知识专家，只输出 JSON。' },
      { role: 'user', content: prompt }
    ],
    cfg
  );
  const data = extractJson(raw.content);
  if (!data || typeof data !== 'object') throw new Error(`LLM 未能生成「${name}」的城市资料`);
  return data;
}

/* ---------- ③ 骨架合并（保证字段完整） ---------- */
const DEF_CLIMATE = {
  hi: [20, 21, 23, 26, 29, 31, 33, 33, 31, 28, 24, 21],
  lo: [12, 13, 15, 18, 21, 24, 26, 26, 24, 20, 16, 13],
  rain: [6, 7, 9, 10, 12, 14, 13, 13, 10, 7, 6, 5],
  note: '气候温和，四季皆宜（数据为 LLM 估算）'
};
const DEF_HOTELS = {
  budget: { name: '市中心经济型酒店', price: 240, desc: '性价比之选，交通便利' },
  comfort: { name: '市区舒适型酒店', price: 480, desc: '位置方便，设施齐全' },
  luxury: { name: '城市地标豪华酒店', price: 1500, desc: '高品质服务与景观' }
};
const DEF_FOOD = [{ name: '当地特色菜', desc: '以本地风味为主，建议咨询酒店或本地人推荐' }];

function validCoords(c) {
  return Array.isArray(c) && c.length === 2 && typeof c[0] === 'number' && typeof c[1] === 'number' && !isNaN(c[0]) && !isNaN(c[1]) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;
}
function validMonthArr(a) {
  return Array.isArray(a) && a.length === 12 && a.every((n) => typeof n === 'number' && !isNaN(n));
}

function mergeCity(name, llm) {
  const skeleton = getCity(name) || null;
  const sk = (k, fb) => (skeleton && skeleton[k] ? skeleton[k] : fb);
  const num = (v, fb) => (typeof v === 'number' && !isNaN(v) ? v : fb);

  const climate = {
    hi: validMonthArr(llm.climate && llm.climate.hi) ? llm.climate.hi : sk('climate', null) && sk('climate', null).hi ? sk('climate', null).hi : DEF_CLIMATE.hi,
    lo: validMonthArr(llm.climate && llm.climate.lo) ? llm.climate.lo : sk('climate', null) && sk('climate', null).lo ? sk('climate', null).lo : DEF_CLIMATE.lo,
    rain: validMonthArr(llm.climate && llm.climate.rain) ? llm.climate.rain : sk('climate', null) && sk('climate', null).rain ? sk('climate', null).rain : DEF_CLIMATE.rain,
    note: (llm.climate && llm.climate.note) || (sk('climate', null) && sk('climate', null).note) || DEF_CLIMATE.note
  };

  const attractions = (Array.isArray(llm.attractions) ? llm.attractions : []).filter(
    (a) => a && a.name && typeof a.name === 'string'
  ).slice(0, 10);

  const hotels = {
    budget: (llm.hotels && llm.hotels.budget) || (skeleton && skeleton.hotels && skeleton.hotels.budget) || DEF_HOTELS.budget,
    comfort: (llm.hotels && llm.hotels.comfort) || (skeleton && skeleton.hotels && skeleton.hotels.comfort) || DEF_HOTELS.comfort,
    luxury: (llm.hotels && llm.hotels.luxury) || (skeleton && skeleton.hotels && skeleton.hotels.luxury) || DEF_HOTELS.luxury
  };

  const food = Array.isArray(llm.food) && llm.food.length ? llm.food : (skeleton && skeleton.food && skeleton.food.length ? skeleton.food : DEF_FOOD);

  const culture = {
    history: (llm.culture && llm.culture.history) || (skeleton && skeleton.culture && skeleton.culture.history) || llm.description || `${name}是一座充满活力的城市。`,
    stories: (llm.culture && Array.isArray(llm.culture.stories) && llm.culture.stories.length ? llm.culture.stories : []).slice(0, 3),
    customs: (llm.culture && llm.culture.customs) || (skeleton && skeleton.culture && skeleton.culture.customs) || '当地民俗丰富，可向本地人了解。',
    figures: (llm.culture && Array.isArray(llm.culture.figures) && llm.culture.figures.length ? llm.culture.figures : []).slice(0, 4)
  };

  const coords = validCoords(llm.coords) ? llm.coords : (skeleton && validCoords(skeleton.coords) ? skeleton.coords : null);
  if (!coords) throw new Error(`「${name}」缺少有效坐标`);

  const pinyin = String(llm.pinyin || name).toLowerCase();

  return {
    id: pinyin.replace(/[^a-z]/g, '') || 'city-' + Date.now(),
    name,
    pinyin,
    aliases: [name, pinyin],
    province: llm.province || (skeleton && skeleton.province) || '',
    coords,
    tier: 'city',
    tagline: llm.tagline || (skeleton && skeleton.tagline) || '',
    description: llm.description || (skeleton && skeleton.description) || `${name}的旅行介绍。`,
    highlights: Array.isArray(llm.highlights) && llm.highlights.length ? llm.highlights.slice(0, 5) : [],
    food,
    hotels,
    climate,
    attractions,
    culture,
    dynamic: true, // 标记：由 LLM 生成
    llmCity: true
  };
}

/* ---------- ④ 注册与解析 ---------- */
/**
 * 确保出发/目的地可用：
 *  - 库内完整城市（无 builtin 标记）→ 直接使用
 *  - 内置骨架城市（builtin，景点/美食等为空）→ LLM 生成画像增强内容
 *  - 完全库外城市 → LLM 生成画像并注册
 * @returns {Promise<{dep, dst, cityData: Array<{name, source}>}>}
 */
async function ensureCities(intent, cfg) {
  const cityData = [];
  const getOrCreate = async (name) => {
    const existing = getCity(name);
    if (existing && !existing.builtin && !existing.llmCity) {
      return existing; // 库内完整城市
    }
    // 库外或骨架：用 LLM 生成画像
    const llm = await generateCityProfile(name, cfg);
    const merged = mergeCity(name, llm);
    if (existing) {
      // 增强内置骨架：原地填充内容字段
      Object.assign(existing, merged);
      cityData.push({ name, source: 'LLM 生成画像（增强骨架）' });
      return existing;
    }
    const city = registerDynamicCity(merged);
    cityData.push({ name, source: 'LLM 动态生成' });
    return city;
  };

  const dep = intent.departure ? await getOrCreate(intent.departure) : null;
  const dst = intent.destination ? await getOrCreate(intent.destination) : null;
  return { dep, dst, cityData };
}

/* ---------- 工具：带 json_mode 重试的 LLM 调用 ---------- */
async function chatWithJsonRetry(messages, cfg) {
  try {
    return await chatComplete({ config: cfg, messages, jsonMode: true, temperature: 0.2 });
  } catch (e) {
    if (/response_format|json_object|400|422/i.test(String(e.message))) {
      return await chatComplete({ config: cfg, messages, jsonMode: false, temperature: 0.2 });
    }
    throw e;
  }
}

module.exports = { parseIntent, generateCityProfile, ensureCities };
