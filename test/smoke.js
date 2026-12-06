// 冒烟测试：加载全部模块并运行若干示例查询
'use strict';
const fs = require('fs');
const path = require('path');

// 语法检查所有 js
const files = [];
function collect(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) collect(p);
    else if (f.endsWith('.js')) files.push(p);
  }
}
collect('.');
let ok = true;
for (const f of files) {
  if (f.includes('debug-scan')) continue;
  try {
    new (require('vm').Script)(fs.readFileSync(f, 'utf8'), { filename: f });
  } catch (e) {
    ok = false;
    console.log('语法错误:', f, e.message);
  }
}
console.log('语法检查:', ok ? '全部通过' : '存在错误');

// 数据完整性
const data = require('../data');
console.log('城市数量:', data.CITIES.length);
const skeletons = data.CITIES.filter((c) => c.builtin);
console.log('内置骨架城市(待LLM增强):', skeletons.length, '->', skeletons.map((c) => c.name).join('、'));
const missing = [];
for (const c of data.CITIES) {
  if (!c.coords || !c.climate || !c.climate.hi || c.climate.hi.length !== 12) missing.push(c.id + ' climate');
  // 骨架城市（builtin）景点/美食/文化为空是预期，LLM 模式会增强
  if (!c.builtin && (!c.attractions || c.attractions.length < 4)) missing.push(c.id + ' attractions');
  if (!c.builtin && (!c.food || c.food.length < 3)) missing.push(c.id + ' food');
  if (!c.builtin && (!c.culture || !c.culture.history)) missing.push(c.id + ' culture');
  if (!c.hotels || !c.hotels.comfort) missing.push(c.id + ' hotels');
}
console.log('数据缺失:', missing.length ? missing.join(', ') : '无');

// 运行示例查询
const agent = require('../lib/agent');
const samples = [
  '从北京到杭州，12月20日出发，玩3天',
  '从上海到三亚，1月15日出发，玩4天，豪华一点',
  '从成都到大理，玩4天，经济出行',
  '从北京到哈尔滨，春节出发，玩5天',
  '从广州到桂林，10月1日出发，玩3天',
  '从重庆到武汉，坐游轮去',
  '从青岛到大连，坐轮渡去，玩2天',
  '从昆明到拉萨，5天，舒适',
  '从香港到厦门，玩2天',
  '从上海到北京，明天出发，玩1天',
  '从哈尔滨到三亚，1月20日出发，玩5天',
  '从深圳到香港，玩2天',
  '随便玩玩' // 应失败并提示
];
for (const s of samples) {
  const r = agent.run(s);
  const dep = r.parsed.departure ? r.parsed.departure.name : '?';
  const dst = r.parsed.destination ? r.parsed.destination.name : '?';
  console.log('---');
  console.log('输入:', s);
  console.log(`解析: ${dep} → ${dst}, ${r.parsed.date}, ${r.parsed.days}天, 预算=${r.parsed.budget}, ok=${r.ok}`);
  if (r.ok) {
    console.log('  路线数:', r.transport.routes.length, '| 首方案:', r.transport.routes[0].title, r.transport.routes[0].timeText, r.transport.routes[0].costText);
    if (/轮渡|游轮|轮船|坐船|乘船|邮轮/.test(s)) {
      for (const rt of r.transport.routes) {
        console.log('    →', rt.title, '|', rt.tags.join('/'), '|', rt.timeText, '|', rt.costText, '|', rt.segments.map((g) => g.modeName + ' ' + g.from + '-' + g.to).join(' ; '));
      }
    }
    console.log('  推荐:', r.transport.recommend);
    console.log('  行程天数:', r.itinerary.daily.length, '| 首日条目:', r.itinerary.daily[0].entries.length, '| 总预算: ¥' + r.itinerary.budget.total);
    console.log('  天气:', r.weather.band.label, r.weather.avgTemp + '℃', '| 装备:', r.weather.gear.length, '件');
    console.log('  文化: 故事', r.culture.stories.length, '个 | 景点故事', r.culture.topAttractions.length, '个');
  } else {
    console.log('  [提示]', r.parsed.notes.join('; '));
  }
}
