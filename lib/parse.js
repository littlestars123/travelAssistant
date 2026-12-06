/**
 * 自然语言输入解析：出发地 / 目的地 / 日期 / 天数 / 预算档位
 */
'use strict';

const { CITIES, matchCity } = require('../data');

// ---------- 日期解析 ----------
function pad2(n) {
  return String(n).padStart(2, '0');
}

function parseDateRaw(text, today = new Date()) {
  let m;

  // 今天 / 明天 / 后天 / 大后天
  if (/(大后天|后天|明天|今天|今日|明日)/.test(text)) {
    let offset = 0;
    if (text.includes('大后天')) offset = 3;
    else if (text.includes('后天')) offset = 2;
    else if (/(明天|明日)/.test(text)) offset = 1;
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    return { date: d, note: '' };
  }

  // 下周X / 下周末
  m = text.match(/下(?:个)?(周末|周|星期)[一二三四五六日天]?/);
  if (m) {
    const d = new Date(today);
    d.setDate(d.getDate() + 7);
    return { date: d, note: '按下周估算' };
  }

  // 节假日（近似日期）
  const festival = [
    ['元旦', 1, 1],
    ['春节', 2, 10],
    ['五一', 5, 1],
    ['端午', 6, 10],
    ['中秋', 9, 15],
    ['国庆', 10, 1]
  ];
  for (const [name, month, day] of festival) {
    if (text.includes(name)) {
      let y = today.getFullYear();
      let d = new Date(y, month - 1, day);
      if (d < today) {
        d = new Date(y + 1, month - 1, day);
      }
      return { date: d, note: `${name}按公历${d.getFullYear()}-${pad2(month)}-${pad2(day)}近似估算` };
    }
  }

  // 2025年12月20日 / 2025-12-20 / 2025/12/20
  m = text.match(/(20\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*[日号]?/);
  if (m) {
    return { date: new Date(+m[1], +m[2] - 1, +m[3]), note: '' };
  }

  // 12月20日 / 12月20号
  m = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/);
  if (m) {
    let y = today.getFullYear();
    let d = new Date(y, +m[1] - 1, +m[2]);
    if (d < today) d = new Date(y + 1, +m[1] - 1, +m[2]);
    return { date: d, note: '' };
  }

  // 12/20 或 12-20（视为月/日）
  m = text.match(/(\d{1,2})[\/\-](\d{1,2})(?!\d)/);
  if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) {
    let y = today.getFullYear();
    let d = new Date(y, +m[1] - 1, +m[2]);
    if (d < today) d = new Date(y + 1, +m[1] - 1, +m[2]);
    return { date: d, note: '' };
  }

  // 默认：一周后
  const d = new Date(today);
  d.setDate(d.getDate() + 7);
  return { date: d, note: '未指定日期，默认一周后出发' };
}

// ---------- 天数解析 ----------
function parseDays(text) {
  let m = text.match(/(\d{1,2})\s*天/);
  if (m) return Math.min(5, Math.max(1, +m[1]));
  const cn = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  m = text.match(/([一两二三四五六七八九十]+)\s*天/);
  if (m) {
    const s = m[1];
    let n = 0;
    if (s.includes('十')) {
      n = 10 + (s.includes('一') ? 1 : 0);
    } else {
      n = cn[s] || 3;
    }
    return Math.min(5, Math.max(1, n));
  }
  if (/周末/.test(text)) return 2;
  if (/(一周|一星期|七天|7天)/.test(text)) return 5; // 上限5天
  return 3; // 默认 3 天
}

// ---------- 城市解析 ----------
function extractCityNames(text) {
  // 长名字优先匹配
  const sorted = [...CITIES].sort((a, b) => b.name.length - a.name.length);
  const found = [];
  let rest = text;
  for (const city of sorted) {
    const re = new RegExp(city.name, 'g');
    while (re.test(rest)) {
      found.push({ city, index: re.lastIndex - city.name.length });
      break; // 每城只取一次
    }
  }
  // 别名匹配（如"蓉城"）
  for (const city of CITIES) {
    for (const alias of city.aliases || []) {
      if (alias.length >= 2 && !found.some((f) => f.city.id === city.id)) {
        const idx = text.indexOf(alias);
        if (idx >= 0) {
          found.push({ city, index: idx });
          break;
        }
      }
    }
  }
  found.sort((a, b) => a.index - b.index);
  // 去重
  const seen = new Set();
  return found.filter((f) => {
    if (seen.has(f.city.id)) return false;
    seen.add(f.city.id);
    return true;
  });
}

/**
 * 主解析函数
 * @param {string} text 用户输入
 * @returns {object} { departure, destination, date, days, budget, note }
 */
function parseQuery(text, today = new Date()) {
  const result = {
    departure: null,
    destination: null,
    date: null,
    dateNote: '',
    days: 3,
    budget: 'comfort',
    budgetNote: '',
    notes: []
  };

  const matches = extractCityNames(text);

  // 借助"从/到/去/至/→/-"等方向词确定主宾
  let departure = null;
  let destination = null;

  const fromMarker = text.match(/从\s*([^\s，。,.、到去至→\-]{2,6})/);
  const toMarker = text.match(/(?:到|去|至|→|->|⇒|去往)\s*([^\s，。,.、]{2,6})/);

  if (matches.length >= 2) {
    departure = matches[0].city;
    destination = matches[matches.length - 1].city;
    if (departure.id === destination.id && matches.length >= 3) {
      destination = matches[matches.length - 2].city;
    }
  } else if (matches.length === 1) {
    // 只有一个城市：结合方向词判断
    const only = matches[0].city;
    if (fromMarker) {
      // 若"从X"且只有一个已知城市，X 即该城 → 目的地未知
      const fm = matchCity(fromMarker[1]);
      if (fm.length && fm[0].city.id === only.id) {
        departure = only;
      } else {
        destination = only;
      }
    } else if (toMarker) {
      destination = only;
    } else {
      // 无方向词：视为目的地
      destination = only;
    }
  } else {
    // 无已知城市：尝试拼音/首字母
    const fm = fromMarker ? matchCity(fromMarker[1]) : [];
    const tm = toMarker ? matchCity(toMarker[1]) : [];
    if (fm.length && tm.length) {
      departure = fm[0].city;
      destination = tm[0].city;
    } else if (fm.length) {
      departure = fm[0].city;
    } else if (tm.length) {
      destination = tm[0].city;
    }
  }

  result.departure = departure;
  result.destination = destination;

  if (!departure || !destination) {
    result.notes.push('请同时告诉我出发地和目的地，例如“从北京到杭州”');
    // 用户给了方向词但没匹配到库内城市 → 明确提示未收录
    const mentioned = [];
    if (fromMarker && !result.departure) mentioned.push(fromMarker[1]);
    if (toMarker && !result.destination) mentioned.push(toMarker[1]);
    for (const name of mentioned) {
      if (name && name.length >= 2) {
        result.notes.push(`暂未收录“${name}”，目前支持的城市：北京、上海、广州、成都、西安、杭州、南京、三亚、厦门、香港、拉萨、哈尔滨、青岛、大理、桂林、深圳、天津、苏州、郑州、沈阳、福州、济南、贵阳、合肥、海口等 30 个城市；也可在 LLM 模式下由模型自动补全该城市资料`);
      }
    }
  }
  if (departure && destination && departure.id === destination.id) {
    result.notes.push('出发地和目的地相同，请换一个目的地试试');
  }

  // 日期
  const d = parseDateRaw(text, today);
  result.date = d.date;
  result.dateNote = d.note;
  if (d.note) result.notes.push(d.note);

  // 天数
  result.days = parseDays(text);

  // 预算
  if (/穷游|经济|省钱|便宜/.test(text)) {
    result.budget = 'budget';
    result.budgetNote = '按经济档规划';
  } else if (/豪华|奢侈|顶配|五星|贵/.test(text)) {
    result.budget = 'luxury';
    result.budgetNote = '按豪华档规划';
  } else {
    result.budget = 'comfort';
    result.budgetNote = '按舒适档规划';
  }

  return result;
}

module.exports = { parseQuery, parseDateRaw, parseDays, extractCityNames };
