/**
 * 城市数据集聚合入口
 * 支持运行时动态注册城市（LLM 兜底生成），并通过版本号让下游（交通网络等）感知变化
 */
'use strict';

const north = require('./cities-north');
const east = require('./cities-east');
const south = require('./cities-south');
const west = require('./cities-west');

// 内置高频城市最小数据（坐标 + 气候），用于 LLM 兜底时校验/填充，避免依赖模型输出精度
const BUILTIN = require('./builtin-cities');

const CITIES = north.concat(east, south, west, BUILTIN);

// 索引：id / 名称 / 别名 / 拼音 → 城市对象
const BY_ID = new Map();
const LOOKUP = new Map();

let _version = 1; // 数据版本：动态注册城市时递增，供下游缓存失效

function indexCity(city) {
  BY_ID.set(city.id, city);
  LOOKUP.set(city.name, city);
  LOOKUP.set(city.pinyin.toLowerCase(), city);
  for (const alias of city.aliases || []) {
    LOOKUP.set(alias.toLowerCase(), city);
  }
}

CITIES.forEach(indexCity);

/**
 * 运行时动态注册城市（LLM 兜底生成后调用）
 * @returns 城市对象
 */
function registerDynamicCity(city) {
  if (!city || !city.id || !city.name) {
    throw new Error('动态城市数据不完整');
  }
  if (getCity(city.id) || getCity(city.name)) return getCity(city.name) || getCity(city.id);
  CITIES.push(city);
  indexCity(city);
  _version++;
  return city;
}

/** 当前城市数据版本号 */
function cityVersion() {
  return _version;
}

/**
 * 模糊匹配城市：优先精确匹配名称/别名/拼音；其次包含匹配；再次拼音首字母匹配。
 * @returns {Array<{city, score}>} 按匹配度排序
 */
function matchCity(query) {
  if (!query) return [];
  const q = String(query).trim().toLowerCase();
  if (!q) return [];
  const exact = LOOKUP.get(q);
  if (exact) return [{ city: exact, score: 100 }];

  const results = [];
  for (const city of CITIES) {
    const names = [city.name, city.pinyin, ...(city.aliases || [])].map((n) => n.toLowerCase());
    if (names.includes(q)) {
      results.push({ city, score: 100 });
      continue;
    }
    // 包含匹配
    for (const n of names) {
      if (n.includes(q) || q.includes(n)) {
        results.push({ city, score: 60 + Math.min(n.length, q.length) });
        break;
      }
    }
  }
  if (results.length === 0) {
    // 拼音首字母匹配，如 "bj" → 北京
    const initials = q.replace(/[^a-z]/g, '');
    if (initials.length >= 2) {
      for (const city of CITIES) {
        const cityInitials = city.pinyin.split('').filter((c) => /[a-z]/.test(c)).slice(0, initials.length).join('');
        // 简单处理：取拼音中非元音部分较难，改用拼音每字首字母
        const words = city.pinyin.replace(/([a-z]+)/g, '$1 ').trim().split(/\s+/);
        const ini = words.map((w) => w[0]).join('');
        if (ini === initials) results.push({ city, score: 90 });
      }
    }
  }
  results.sort((a, b) => b.score - a.score);
  return results;
}

function getCity(idOrName) {
  return BY_ID.get(idOrName) || LOOKUP.get(String(idOrName).toLowerCase()) || null;
}

function allCities() {
  return CITIES.map((c) => ({
    id: c.id,
    name: c.name,
    pinyin: c.pinyin,
    province: c.province,
    tier: c.tier,
    tagline: c.tagline
  }));
}

module.exports = { CITIES, allCities, getCity, matchCity, registerDynamicCity, cityVersion };
