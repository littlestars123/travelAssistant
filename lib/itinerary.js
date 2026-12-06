/**
 * 行程规划引擎：按天数生成逐日时间线（景点 + 吃喝 + 住宿 + 交通 + 预算）
 */
'use strict';

const { getCity } = require('../data');
const { fmtMoney } = require('./geo');

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

// 兜底活动池（当景点不够排满天数时填充，保证行程丰满）
const ACTIVITY_POOL = [
  { name: '城市漫步 · 老街巷', emoji: '🚶', detail: '深入老城街巷，感受当地人的日常烟火气', cost: 0 },
  { name: '本地美食探店', emoji: '🍢', detail: '跟着大众点评高分榜打卡当地人气小吃', cost: 80 },
  { name: '夜市/夜景观赏', emoji: '🌃', detail: '入夜后去最热闹的街区看城市夜景', cost: 0 },
  { name: '咖啡馆/茶馆小憩', emoji: '☕', detail: '找一家本地特色咖啡馆或茶馆，慢下来发发呆', cost: 45 },
  { name: '书店/文创店打卡', emoji: '📚', detail: '逛逛城市书店与文创集市，挑一件伴手礼', cost: 60 },
  { name: '公园晨练/散步', emoji: '🌳', detail: '清晨去城市公园散步，看本地人晨练', cost: 0 },
  { name: '博物馆/美术馆观展', emoji: '🖼️', detail: '看看近期展览，给行程加点文化浓度', cost: 40 },
  { name: '购物街区买买买', emoji: '🛍️', detail: '去当地特色商业街，淘点地方特产与手信', cost: 150 },
  { name: '夜景灯光秀', emoji: '✨', detail: '登高或临水，看城市华灯初上的瞬间', cost: 30 },
  { name: '本地菜市场巡礼', emoji: '🥬', detail: '钻进本地菜市场，是最接地气的城市打开方式', cost: 30 }
];

const TRANSPORT_TIPS = [
  '🚇 景点间建议地铁出行，约20-30分钟',
  '🚶 两个景点相距不远，步行15分钟可达',
  '🚕 打车或网约车约15分钟，市区拥堵注意预留时间',
  '🚌 公交直达，沿途还能看看城市街景',
  '🚲 共享单车骑行，低碳又自由'
];

const MEAL_COST = { budget: 60, comfort: 100, luxury: 180 };
const LOCAL_TRANSPORT_DAY = { budget: 20, comfort: 35, luxury: 60 };

/** 生成行程 */
function buildItinerary(cityId, startDate, days, budgetTier = 'comfort') {
  const city = getCity(cityId);
  const attractions = [...city.attractions];
  const used = [];

  // 排序：评分高优先，兼顾类型多样性
  const slotOrder = { morning: 0, afternoon: 1, evening: 2, night: 3, flex: 4 };
  attractions.sort((a, b) => {
    const slotDiff = slotOrder[a.slot] - slotOrder[b.slot];
    if (slotDiff !== 0) return slotDiff;
    return b.rating - a.rating;
  });

  const daily = [];
  let actIndex = 0;
  let poolIndex = 0;

  const pickAttraction = () => {
    if (actIndex < attractions.length) {
      const a = attractions[actIndex++];
      used.push(a.name);
      return a;
    }
    return null;
  };
  const pickPool = () => {
    const item = ACTIVITY_POOL[poolIndex % ACTIVITY_POOL.length];
    poolIndex++;
    return item;
  };

  const themeNames = ['经典地标日', '文化深度日', '自然休闲日', '市井烟火日', '慢旅行日'];

  for (let d = 0; d < days; d++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + d);
    const dateText = `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()]}`;

    // 分配景点：上午 + 下午 + 傍晚/夜间
    const morning = pickAttraction();
    const afternoon = pickAttraction();
    const evening = pickAttraction() || pickPool();

    const entries = [];

    // 早餐
    const food0 = city.food[d % city.food.length];
    const food1 = city.food[(d + 1) % city.food.length];
    const food2 = city.food[(d + 2) % city.food.length];
    entries.push({
      time: '07:30-08:30',
      emoji: '🍜',
      title: '早餐',
      detail: `${food0.name} —— ${food0.desc}。酒店周边找本地人排队的早点铺准没错`,
      cost: MEAL_COST[budgetTier] * 0.4
    });

    // 上午
    if (morning) {
      entries.push({
        time: '09:00-12:00',
        emoji: '🏛️',
        title: morning.name,
        detail: `${morning.desc}（门票¥${morning.price}，建议游玩${morning.hours}小时）`,
        cost: morning.price
      });
    } else {
      const p = pickPool();
      entries.push({ time: '09:00-11:30', emoji: p.emoji, title: p.name, detail: p.detail, cost: p.cost });
    }

    // 午餐
    entries.push({
      time: '12:00-13:30',
      emoji: '🍽️',
      title: '午餐',
      detail: `${food1.name} —— ${food1.desc}`,
      cost: MEAL_COST[budgetTier]
    });

    // 下午
    if (afternoon) {
      entries.push({
        time: '14:00-17:00',
        emoji: '🏞️',
        title: afternoon.name,
        detail: `${afternoon.desc}（门票¥${afternoon.price}，建议游玩${afternoon.hours}小时）`,
        cost: afternoon.price
      });
    } else {
      const p = pickPool();
      entries.push({ time: '14:00-16:30', emoji: p.emoji, title: p.name, detail: p.detail, cost: p.cost });
    }

    // 晚餐
    entries.push({
      time: '17:30-19:00',
      emoji: '🥘',
      title: '晚餐',
      detail: `${food2.name} —— ${food2.desc}`,
      cost: MEAL_COST[budgetTier]
    });

    // 晚上
    if (evening && evening.name) {
      const isNight = evening.slot === 'night';
      entries.push({
        time: isNight ? '19:30-22:00' : '19:30-21:30',
        emoji: '🌙',
        title: evening.name,
        detail: `${evening.desc}（门票¥${evening.price}）`,
        cost: evening.price
      });
    } else {
      const p = pickPool();
      entries.push({ time: '19:30-21:30', emoji: p.emoji, title: p.name, detail: p.detail, cost: p.cost });
    }

    // 交通贴士
    entries.push({
      time: '全天',
      emoji: '🚗',
      title: '交通贴士',
      detail: TRANSPORT_TIPS[d % TRANSPORT_TIPS.length] + `；当日市内交通预算约 ¥${LOCAL_TRANSPORT_DAY[budgetTier]}`,
      cost: LOCAL_TRANSPORT_DAY[budgetTier]
    });

    // 当日预算
    const dayBudget = entries.reduce((s, e) => s + Math.round(e.cost || 0), 0);

    daily.push({
      day: d + 1,
      date: dateText,
      theme: themeNames[d % themeNames.length],
      entries,
      budget: Math.round(dayBudget)
    });
  }

  // 酒店
  const hotel = city.hotels[budgetTier] || city.hotels.comfort;
  const nights = Math.max(0, days - 1);
  const hotelTotal = hotel.price * nights;

  // 总预算
  const attractionTotal = used.reduce((s, name) => {
    const a = city.attractions.find((x) => x.name === name);
    return s + (a ? a.price : 0);
  }, 0);
  const foodTotal = daily.length * MEAL_COST[budgetTier] * 2.4;
  const transportTotal = daily.length * LOCAL_TRANSPORT_DAY[budgetTier];
  const total = Math.round(attractionTotal + foodTotal + transportTotal + hotelTotal);

  const tierNames = { budget: '经济型', comfort: '舒适型', luxury: '豪华型' };
  const nightText = nights === 0 ? '当日往返' : `${nights}晚`;

  const hotelOptions = ['budget', 'comfort', 'luxury'].map((tier) => {
    const label = tier === 'budget' ? '经济' : tier === 'comfort' ? '舒适' : '豪华';
    const h = (city.hotels && city.hotels[tier]) || {};
    const price = Number(h.price) || 0;
    return {
      tier,
      tierLabel: label,
      name: h.name,
      price: h.price,
      desc: h.desc || '',
      area: h.area || '',
      stars: h.stars,
      room_type: h.room_type || '标准间',
      nights,
      total_estimated: price * nights
    };
  });

  return {
    cityName: city.name,
    city: city.name,
    cityId: city.id,
    days,
    startDate: daily[0] && daily[0].date,
    budgetTier: budgetTier,
    period: `${daily[0].date} ~ ${daily[daily.length - 1].date}`,
    overview: `为你规划了${city.name}${days}天${nightText}行程，覆盖「${used.slice(0, 6).join('、')}」等核心体验，按${tierNames[budgetTier]}标准安排食宿，全程预算约 ¥${fmtMoney(total)}。`,
    daily,
    hotels: {
      tier: tierNames[budgetTier],
      name: hotel.name,
      price: hotel.price,
      nights,
      total: hotelTotal,
      desc: hotel.desc,
      area: hotel.area || '',
      stars: hotel.stars,
      room_type: hotel.room_type || '标准间',
      tip: nights === 0 ? '当天往返无需住宿，如需过夜可参考该酒店' : `建议入住 ${hotel.name}（约¥${hotel.price}/晚）`
    },
    hotel_options: hotelOptions,
    budget: {
      attractions: attractionTotal,
      food: Math.round(foodTotal),
      transport: transportTotal,
      hotel: hotelTotal,
      total,
      totalText: '¥' + fmtMoney(total),
      tier: budgetTier
    },
    attractionsUsed: used
  };
}

module.exports = { buildItinerary };
