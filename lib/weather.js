/**
 * 天气与穿搭建议引擎
 * 依据城市月度气候数据（气温/降水/海拔等），生成出行期间的天气概况、穿搭分档与装备清单
 */
'use strict';

const { getCity } = require('../data');
const { fmtMoney } = require('./geo');

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 温度分档 → 穿搭建议 */
const OUTFIT_BANDS = [
  {
    range: [-99, -10],
    label: '极寒',
    emoji: '🥶',
    summary: '冰天雪地，务必全副武装',
    outfits: [
      '🧥 长款加厚羽绒服（含绒量90%+）',
      '🧶 保暖内衣 + 羊毛衫叠穿',
      '🧣 围巾、帽子、手套三件套',
      '👖 加绒冲锋裤/羽绒裤',
      '🥾 防滑雪地靴，鞋底抓地力强',
      '😷 口罩防寒防风'
    ],
    tip: '建议随身携带暖宝宝，手机注意保暖防止掉电'
  },
  {
    range: [-10, 0],
    label: '严寒',
    emoji: '🧊',
    summary: '天寒地冻，注意保暖',
    outfits: [
      '🧥 厚羽绒服或加厚呢大衣',
      '🧶 毛衣/羊绒衫 + 保暖内衣',
      '🧣 围巾手套备好，早晚风大',
      '👖 加绒裤或厚牛仔裤',
      '🥾 保暖防滑鞋'
    ],
    tip: '室内外温差大，进室内及时脱外套防感冒'
  },
  {
    range: [0, 10],
    label: '冷',
    emoji: '🌬️',
    summary: '气温较低，厚外套是刚需',
    outfits: [
      '🧥 呢大衣/夹棉外套或轻薄羽绒服',
      '👕 毛衣 + 打底衫',
      '👖 牛仔裤/休闲裤即可',
      '🧣 备一条围巾抵御早晚冷风',
      '👟 舒适运动鞋'
    ],
    tip: '早晚与白天温差明显，建议洋葱式叠穿'
  },
  {
    range: [10, 18],
    label: '微凉',
    emoji: '🍂',
    summary: '体感舒适偏凉，薄外套正好',
    outfits: [
      '🧥 风衣/牛仔外套/薄夹克',
      '👕 长袖T恤或卫衣打底',
      '👖 牛仔裤/休闲裤',
      '🧦 长袜护踝，凉风不侵',
      '👟 舒适百搭运动鞋'
    ],
    tip: '早晚加一件薄外套，中午可单穿长袖'
  },
  {
    range: [18, 26],
    label: '舒适',
    emoji: '😎',
    summary: '体感舒适，出行黄金天气',
    outfits: [
      '👕 短袖/长袖T恤皆可',
      '👖 休闲裤/裙装自由搭配',
      '🧥 备一件薄外套/防晒衣（早晚或空调房用）',
      '👟 轻便运动鞋或凉鞋',
      '🕶️ 墨镜凹造型又防晒'
    ],
    tip: '早晚温差仍存在，薄外套随身带'
  },
  {
    range: [26, 32],
    label: '热',
    emoji: '🥵',
    summary: '炎热，注意防暑降温',
    outfits: [
      '👕 透气短袖/速干衣',
      '🩳 短裤/裙装/薄长裤',
      '🧢 遮阳帽必备',
      '🕶️ 墨镜防晒',
      '👡 凉鞋/透气运动鞋'
    ],
    tip: '正午避免长时间暴晒，多补水防中暑'
  },
  {
    range: [32, 99],
    label: '炎热',
    emoji: '🔥',
    summary: '酷暑难耐，防晒防暑并重',
    outfits: [
      '👕 轻薄透气短袖，浅色系更凉快',
      '🩳 短裤/沙滩裤',
      '🧢 宽檐遮阳帽',
      '🕶️ 墨镜 + 防晒面巾',
      '👡 凉鞋，注意脚部防晒'
    ],
    tip: '及时补水，可携带小风扇/降温喷雾'
  }
];

/** 月份气候摘要 */
function monthSummary(city, month) {
  const c = city.climate;
  return {
    hi: c.hi[month - 1],
    lo: c.lo[month - 1],
    rain: c.rain[month - 1]
  };
}

/**
 * 生成天气+穿搭建议
 * @param {string} cityId 城市id
 * @param {Date} startDate 出发日期
 * @param {number} days 游玩天数
 */
function buildWeather(cityId, startDate, days) {
  const city = getCity(cityId);
  const months = new Set();
  for (let i = 0; i < days; i++) {
    const d = new Date(startDate);
    d.setDate(d.getDate() + i);
    months.add(d.getMonth() + 1);
  }
  const monthList = [...months].sort((a, b) => a - b);

  // 聚合气温
  let hiMax = -99;
  let loMin = 99;
  let rainSum = 0;
  const monthInfos = monthList.map((m) => {
    const s = monthSummary(city, m);
    hiMax = Math.max(hiMax, s.hi);
    loMin = Math.min(loMin, s.lo);
    rainSum += s.rain;
    return { month: m, ...s, name: `${m}月` };
  });

  const avgRain = rainSum / monthList.length;
  const avgTemp = (hiMax + loMin) / 2;

  // 分档
  const band = OUTFIT_BANDS.find((b) => avgTemp >= b.range[0] && avgTemp < b.range[1]) || OUTFIT_BANDS[4];

  // 装备清单（按条件追加）
  const gear = [];
  if (avgRain >= 8) gear.push({ emoji: '☂️', item: '折叠雨伞/便携雨衣', why: `出行期间降水较多（月均${Math.round(avgRain)}天）` });
  if (avgTemp >= 24) gear.push({ emoji: '🧴', item: '高倍防晒霜（SPF50+）', why: '日照强烈，紫外线强' });
  if (avgTemp <= 5) gear.push({ emoji: '🔥', item: '暖宝宝/保温杯', why: '低温天气保暖必备' });
  if (city.id === 'lhasa') {
    gear.push({ emoji: '🫁', item: '红景天/高原安等抗高反药物', why: '拉萨海拔3650米，首日避免剧烈运动' });
    gear.push({ emoji: '💧', item: '保湿用品 + 润唇膏', why: '高原干燥，紫外线极强' });
  }
  if (['kunming', 'dali'].includes(city.id)) {
    gear.push({ emoji: '🧴', item: '防晒霜 + 墨镜', why: '高原紫外线强烈，云贵地区日照充沛' });
  }
  if (['sanya', 'qingdao', 'xiamen', 'dalian'].includes(city.id) && avgTemp >= 22) {
    gear.push({ emoji: '🩱', item: '泳衣/泳镜/沙滩巾', why: '海滨城市，玩水必备' });
  }
  if (['sanya', 'xiamen', 'guangzhou', 'guilin', 'chongqing', 'chengdu'].includes(city.id) && (monthList.some((m) => m >= 5 && m <= 9))) {
    gear.push({ emoji: '🦟', item: '驱蚊液/防蚊贴', why: '南方夏季蚊虫较多' });
  }
  if (city.id === 'harbin' && avgTemp <= 0) {
    gear.push({ emoji: '❄️', item: '冰爪/防滑鞋套', why: '冰雪路面湿滑' });
  }
  if (city.id === 'lhasa' || (['kunming', 'dali'].includes(city.id) && avgTemp <= 15)) {
    gear.push({ emoji: '🧥', item: '抓绒/轻羽绒夹克', why: '高原昼夜温差大' });
  }
  // 通用
  gear.push({ emoji: '🔋', item: '充电宝（2万毫安）+ 数据线', why: '拍照导航耗电快' });
  gear.push({ emoji: '💊', item: '常用药（肠胃药/感冒药/创可贴）', why: '异地饮食气候适应期' });
  gear.push({ emoji: '🪪', item: '身份证/学生证等证件', why: '购票与优惠必备' });

  const dateStr = `${startDate.getMonth() + 1}月${startDate.getDate()}日`;
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + days - 1);
  const endStr = `${endDate.getMonth() + 1}月${endDate.getDate()}日`;

  return {
    cityName: city.name,
    period: `${dateStr} - ${endStr}`,
    weekday: WEEKDAYS[startDate.getDay()],
    months: monthInfos,
    summary: `${city.name}出行期间（${dateStr}~${endStr}）气温约 ${loMin}~${hiMax}℃，${band.label}天气，${band.summary}。${city.climate.note}。`,
    avgTemp: Math.round(avgTemp),
    band: {
      label: band.label,
      emoji: band.emoji,
      summary: band.summary,
      outfits: band.outfits,
      tip: band.tip
    },
    gear,
    climateNote: city.climate.note
  };
}

module.exports = { buildWeather, monthSummary, OUTFIT_BANDS };
