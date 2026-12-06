/**
 * 交通网络与多方式路线规划引擎
 *
 * 支持交通工具：高铁/动车 (train)、普速夜车 (night)、飞机 (flight)、轮渡 (ferry)、游轮 (cruise)
 * 提供：直达、全程铁路中转、空铁联运、含轮渡/游轮特色方案等
 */
'use strict';

const { CITIES, getCity, cityVersion } = require('../data');
const { railDistanceKm, formatDuration, fmtMoney, seededRand } = require('./geo');

// 交通方式定义
const MODES = {
  train: { name: '高铁', emoji: '🚄', speed: 290, basePrice: 0.46, timeExtra: 0.6, priceExtra: 5 },
  night: { name: '夜车卧铺', emoji: '🛏️', speed: 95, basePrice: 0.38, timeExtra: 1.0, priceExtra: 10 },
  flight: { name: '飞机', emoji: '✈️', speed: 750, basePrice: 0.62, timeExtra: 2.2, priceExtra: 150 },
  ferry: { name: '轮渡', emoji: '⛴️', speed: 0, basePrice: 0, timeExtra: 0, priceExtra: 0 },
  cruise: { name: '游轮', emoji: '🚢', speed: 0, basePrice: 0, timeExtra: 0, priceExtra: 0 }
};

// 六大交通枢纽（用于空铁联运中转搜索）
const HUBS = new Set(['beijing', 'shanghai', 'guangzhou', 'chengdu', 'xian', 'wuhan']);

// 手工维护的特色水上航线：{from, to, type, duration(小时), cost, name, note}
const SPECIAL_SEA = [
  { from: 'qingdao', to: 'dalian', type: 'ferry', duration: 7, cost: 260, name: '渤海轮渡', note: '夕发朝至，海上可看日出' },
  { from: 'dalian', to: 'qingdao', type: 'ferry', duration: 7, cost: 260, name: '渤海轮渡', note: '夕发朝至，海上可看日出' },
  { from: 'xiamen', to: 'hongkong', type: 'ferry', duration: 4, cost: 380, name: '高速客轮', note: '穿行南海，海景一路相伴' },
  { from: 'hongkong', to: 'xiamen', type: 'ferry', duration: 4, cost: 380, name: '高速客轮', note: '穿行南海，海景一路相伴' },
  { from: 'hongkong', to: 'sanya', type: 'cruise', duration: 36, cost: 2200, name: '丽星邮轮', note: '一价全包：船票+餐饮+娱乐，海上过夜' },
  { from: 'sanya', to: 'hongkong', type: 'cruise', duration: 36, cost: 2200, name: '丽星邮轮', note: '一价全包：船票+餐饮+娱乐，海上过夜' },
  { from: 'chongqing', to: 'wuhan', type: 'cruise', duration: 72, cost: 1500, name: '长江三峡游轮', note: '穿行三峡画廊，含船票+船上餐饮，3天2晚' },
  { from: 'wuhan', to: 'chongqing', type: 'cruise', duration: 72, cost: 1500, name: '长江三峡游轮', note: '穿行三峡画廊，含船票+船上餐饮，3天2晚' }
];

// 铁路方式是否可用（高铁 vs 夜车）
function railModesFor(distKm) {
  const modes = [];
  if (distKm <= 1900) modes.push('train');
  if (distKm >= 700 && distKm <= 2200) modes.push('night');
  return modes;
}

/** 构建全量边集（有向，from→to） */
function buildEdges() {
  const edges = []; // {from, to, type, duration, cost, name, note, direct?}
  const byPair = new Map(); // "from>to" → edges[]
  const add = (e) => {
    edges.push(e);
    const key = `${e.from}>${e.to}`;
    if (!byPair.has(key)) byPair.set(key, []);
    byPair.get(key).push(e);
  };

  for (let i = 0; i < CITIES.length; i++) {
    for (let j = 0; j < CITIES.length; j++) {
      if (i === j) continue;
      const a = CITIES[i];
      const b = CITIES[j];
      const dist = railDistanceKm(a.coords, b.coords);

      // 高铁 / 夜车
      for (const m of railModesFor(dist)) {
        const def = MODES[m];
        const duration = dist / def.speed + def.timeExtra;
        const cost = Math.round(dist * def.basePrice + def.priceExtra);
        const rnd = seededRand(`${a.id}-${b.id}-${m}`);
        let name;
        let note;
        if (m === 'train') {
          name = `G${Math.floor(rnd() * 8000) + 1000}次 高铁`;
          note = dist <= 1200 ? '全程高速，快捷舒适' : '长途高铁，建议选靠窗座';
        } else {
          name = `Z${Math.floor(rnd() * 900) + 100}次 夕发朝至`;
          note = '晚上出发清晨到达，省一晚住宿';
        }
        add({ from: a.id, to: b.id, type: m, duration, cost, name, note });
      }

      // 飞机（250km 以上）
      const airDist = railDistanceKm(a.coords, b.coords);
      if (airDist >= 250) {
        const duration = airDist / MODES.flight.speed + MODES.flight.timeExtra;
        const cost = Math.round(airDist * MODES.flight.basePrice + MODES.flight.priceExtra);
        const rnd = seededRand(`${a.id}-${b.id}-flight`);
        const airline = ['CA', 'MU', 'CZ', 'HU', '3U', 'MF', 'HO'][Math.floor(rnd() * 7)];
        const name = `${airline}${Math.floor(rnd() * 8000) + 1000} 航班`;
        add({ from: a.id, to: b.id, type: 'flight', duration, cost, name, note: '含机场候机与值机时间' });
      }
    }
  }

  // 特色水上航线
  for (const s of SPECIAL_SEA) {
    add({ from: s.from, to: s.to, type: s.type, duration: s.duration, cost: s.cost, name: s.name, note: s.note });
  }

  return { edges, byPair };
}

// 网络惰性构建：数据版本变化（动态注册城市）时自动重建
let NETWORK = null;
let NETWORK_VERSION = -1;

function getNetwork() {
  const v = cityVersion();
  if (!NETWORK || NETWORK_VERSION !== v) {
    NETWORK = buildEdges();
    NETWORK_VERSION = v;
  }
  return NETWORK;
}

/** 某对城市间的直达边 */
function directEdges(fromId, toId) {
  return getNetwork().byPair.get(`${fromId}>${toId}`) || [];
}

/** 中转搜索：最多 maxLegs 段，返回多种候选（按耗时/价格各保留若干） */
function searchMultiLeg(fromId, toId, maxLegs, allowedTypes) {
  if (fromId === toId) return [];
  const results = [];
  const seenKeys = new Set();

  const push = (legs) => {
    const key = legs.map((l) => `${l.type}:${l.from}>${l.to}`).join('|');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const totalHours = legs.reduce((s, l) => s + l.duration, 0);
    const totalCost = legs.reduce((s, l) => s + l.cost, 0);
    results.push({ legs, totalHours, totalCost, transfers: legs.length - 1 });
  };

  // 递归枚举（限制分支，保证性能与质量）
  const typesSet = new Set(allowedTypes);
  const walk = (cur, legs) => {
    const legCount = legs.length;
    // 当前站直达目标（得到 legCount+1 段路线）
    const targetEdges = directEdges(cur, toId).filter((e) => typesSet.has(e.type));
    for (const e of targetEdges) {
      push([...legs, e]);
    }
    if (legCount + 1 >= maxLegs) return;
    // 中间城市候选：优先枢纽，其次其他城市（控制候选数）
    const candidates = CITIES.filter((c) => c.id !== fromId && c.id !== toId && c.id !== cur);
    candidates.sort((a, b) => {
      const ah = HUBS.has(a.id) ? 0 : 1;
      const bh = HUBS.has(b.id) ? 0 : 1;
      return ah - bh;
    });
    const limited = candidates.slice(0, legCount === 0 ? 14 : 8);
    for (const c of limited) {
      const nextEdges = directEdges(cur, c.id).filter((e) => typesSet.has(e.type));
      for (const e of nextEdges) {
        walk(c.id, [...legs, e]);
      }
    }
  };

  walk(fromId, []);
  return results;
}

/** 单段信息展示 */
function describeSegment(seg, index, totalLegs) {
  const fromCity = getCity(seg.from);
  const toCity = getCity(seg.to);
  const mode = MODES[seg.type];
  let timeText;
  if (seg.type === 'night') {
    timeText = '约1晚 (20:00 发车 → 次日 07:00 到达)';
  } else if (seg.type === 'cruise') {
    timeText = formatDuration(seg.duration, { nights: true });
  } else {
    timeText = formatDuration(seg.duration);
  }
  return {
    index,
    type: seg.type,
    modeName: mode.name,
    emoji: mode.emoji,
    from: fromCity.name,
    to: toCity.name,
    name: seg.name,
    duration: seg.duration,
    timeText,
    cost: seg.cost,
    note: seg.note
  };
}

/** 生成路线方案（最多 maxRoutes 条，优先多样性） */
function planRoutes(fromId, toId, maxRoutes = 5, opts = {}) {
  const preferSea = !!opts.preferSea;
  if (fromId === toId) {
    return { routes: [], sameCity: true };
  }

  const candidates = [];

  // 1) 直达
  const dirs = directEdges(fromId, toId);
  for (const e of dirs) {
    candidates.push({ legs: [e], totalHours: e.duration, totalCost: e.cost, transfers: 0 });
  }

  // 2) 全程铁路（高铁+夜车，最多3段）
  const railOnly = searchMultiLeg(fromId, toId, 3, ['train', 'night']);
  // 3) 空铁联运（飞机+高铁，最多2段）
  const mixed = searchMultiLeg(fromId, toId, 2, ['flight', 'train']);
  // 4) 全程飞机经停（长线更便宜），最多2段
  const airOnly = searchMultiLeg(fromId, toId, 2, ['flight']);
  // 5) 含轮渡/游轮的特色方案（最多3段）
  const sea = searchMultiLeg(fromId, toId, 3, ['ferry', 'cruise', 'train', 'flight']);

  const all = [...railOnly, ...mixed, ...airOnly, ...sea];

  // 去重（按段签名）
  const seen = new Set();
  for (const r of all) {
    const key = r.legs.map((l) => `${l.type}:${l.from}>${l.to}`).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(r);
  }

  if (candidates.length === 0) {
    return { routes: [], sameCity: false, error: '暂未找到可行路线' };
  }

  // 打标签
  const tagRoute = (r) => {
    const tags = [];
    const types = r.legs.map((l) => l.type);
    if (r.legs.length === 1 && types[0] === 'flight') tags.push('直达');
    if (r.legs.length === 1 && types[0] === 'train') tags.push('直达');
    if (r.legs.length === 1 && types[0] === 'night') tags.push('夕发朝至');
    if (r.legs.length === 1 && types[0] === 'ferry') tags.push('轮渡直达');
    if (r.legs.length === 1 && types[0] === 'cruise') tags.push('游轮体验');
    if (r.legs.length === 0) tags.push('直飞');
    if (types.every((t) => t === 'train')) tags.push('全程高铁');
    if (types.every((t) => t === 'train' || t === 'night')) tags.push('全程铁路');
    if (types.includes('flight') && types.includes('train')) tags.push('空铁联运');
    if (types.includes('ferry') || types.includes('cruise')) {
      tags.push(r.legs.length > 1 ? '水上观光绕行' : '含水上交通');
    }
    if (r.transfers === 0) tags.push('少换乘');
    if (r.transfers <= 1 && r.legs.length > 1) tags.push('仅1次换乘');
    if (types.includes('night')) tags.push('卧铺夜车');
    return tags;
  };

  const rank = (r) => r.totalHours * 2.2 + r.totalCost / 12 + r.transfers * 55;

  // 挑选：最快 / 最省 / 少换乘 / 特色 / 均衡
  const picked = [];
  const keyOf = (r) => r.legs.map((l) => `${l.type}:${l.from}>${l.to}`).join('|');
  const addIfNotPicked = (r) => {
    if (!r) return;
    const key = keyOf(r);
    if (!picked.some((p) => p._key === key)) {
      picked.push({ ...r, _key: key });
    }
  };

  const byTime = [...candidates].sort((a, b) => a.totalHours - b.totalHours);
  const byCost = [...candidates].sort((a, b) => a.totalCost - b.totalCost);
  const byTransfer = [...candidates].sort((a, b) => a.transfers - b.transfers || a.totalHours - b.totalHours);
  const byRank = [...candidates].sort((a, b) => rank(a) - rank(b));

  const isSea = (r) => r.legs.some((l) => l.type === 'ferry' || l.type === 'cruise');
  // 水上方案：仅当用户点名坐船，或为单段直达轮渡/游轮（非绕行）时纳入备选
  const directSea = byRank.find((r) => isSea(r) && r.legs.length === 1) || null;
  const seaBest = preferSea ? byRank.find(isSea) || null : directSea;

  // 用户点名要坐船：水上方案优先
  if (preferSea && seaBest) {
    addIfNotPicked(seaBest);
  }
  addIfNotPicked(byTime[0]);
  addIfNotPicked(byCost[0]);
  addIfNotPicked(byTransfer[0]);
  // 特色：含水上交通的直达方案（若尚未选中）
  addIfNotPicked(seaBest);
  // 全程高铁
  const railPick = byRank.find((r) => r.legs.every((l) => l.type === 'train') && r.legs.length > 1 && !picked.some((p) => p._key === keyOf(r)));
  addIfNotPicked(railPick);
  // 空铁联运
  const mixPick = byRank.find((r) => r.legs.some((l) => l.type === 'flight') && r.legs.some((l) => l.type === 'train') && !picked.some((p) => p._key === keyOf(r)));
  addIfNotPicked(mixPick);
  // 补齐
  for (const r of byRank) {
    if (picked.length >= maxRoutes) break;
    addIfNotPicked(r);
  }

  // 输出标注
  const fastestKey = keyOf(byTime[0]);
  const cheapestKey = keyOf(byCost[0]);
  const routes = picked.slice(0, maxRoutes).map((r, i) => {
    const tags = tagRoute(r);
    if (keyOf(r) === fastestKey && !tags.includes('最快')) tags.unshift('最快');
    if (keyOf(r) === cheapestKey && !tags.includes('最省钱')) tags.unshift('最省钱');
    const segments = r.legs.map((seg, idx) => describeSegment(seg, idx + 1, r.legs.length));
    return {
      id: `route-${i + 1}`,
      title: makeTitle(segments, r.legs.length),
      tags,
      transfers: r.transfers,
      totalHours: Math.round(r.totalHours * 10) / 10,
      timeText: r.legs.length === 1 && r.legs[0].type === 'night' ? '约1晚' : formatDuration(r.totalHours),
      totalCost: Math.round(r.totalCost),
      costText: `¥${fmtMoney(r.totalCost)}`,
      segments
    };
  });

  // 推荐语
  let recommend;
  if (preferSea && seaBest) {
    const seaRoute = routes.find((r) => r.segments.some((s) => s.type === 'ferry' || s.type === 'cruise'));
    if (seaRoute) {
      recommend = `你点名要坐船，优先推荐「${seaRoute.title}」（${seaRoute.timeText}，${seaRoute.costText}）——${seaRoute.segments.map((s) => s.note).filter(Boolean).join('；')}`;
    } else {
      recommend = `暂未找到合适的船运直达，给你安排了其他方案`;
    }
  } else {
    const fastest = routes.find((r) => r.tags.includes('最快'));
    const cheapest = routes.find((r) => r.tags.includes('最省钱'));
    if (fastest && cheapest && fastest.id !== cheapest.id) {
      recommend = `时间紧张选「${fastest.title}」（${fastest.timeText}），预算优先选「${cheapest.title}」（${cheapest.costText}）`;
    } else if (routes[0]) {
      recommend = `推荐「${routes[0].title}」，耗时 ${routes[0].timeText}，费用 ${routes[0].costText}`;
    }
  }

  return { routes, sameCity: false, recommend };
}

function makeTitle(segments, legCount) {
  if (legCount === 1) {
    const s = segments[0];
    if (s.type === 'flight') return `直飞 ${s.from}→${s.to}`;
    if (s.type === 'train') return `高铁直达 ${s.from}→${s.to}`;
    if (s.type === 'night') return `夕发朝至卧铺 ${s.from}→${s.to}`;
    if (s.type === 'ferry') return `轮渡直达 ${s.from}→${s.to}`;
    if (s.type === 'cruise') return `游轮直达 ${s.from}→${s.to}`;
  }
  const types = segments.map((s) => s.modeName);
  const typeLabel = [...new Set(types)].join(' + ');
  return `${typeLabel} · ${segments.length - 1}次换乘`;
}

/** 检查两个城市之间是否可直达（用于前端提示） */
function hasDirect(fromId, toId) {
  return directEdges(fromId, toId).length > 0;
}

module.exports = { planRoutes, directEdges, hasDirect, MODES, HUBS };
