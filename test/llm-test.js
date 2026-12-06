/**
 * LLM plan-execute 模式测试：通过注入假 fetch 走完整链路
 * 场景：① 成功（plan→execute→summarize→merge） ② LLM 返回垃圾 → 回退 ③ HTTP 500 → 回退 ④ 未配置 → 规则模式
 */
'use strict';

const agent = require('../lib/agent');

const PLAN_JSON = JSON.stringify({
  analysis: '用户想去杭州过周末，需要交通、天气、行程与文化全套方案',
  intent: { departure: '北京', destination: '杭州', date: '2026-12-20', days: 3, budget: 'comfort' },
  steps: [
    { tool: 'plan_transport', args: { from: '北京', to: '杭州' }, purpose: '规划交通路线' },
    { tool: 'get_weather_advice', args: { city: '杭州', date: '2026-12-20', days: 3 }, purpose: '查询天气穿搭' },
    { tool: 'plan_itinerary', args: { city: '杭州', date: '2026-12-20', days: 3, budget: 'comfort' }, purpose: '安排逐日行程' },
    { tool: 'get_culture_stories', args: { city: '杭州' }, purpose: '准备文化故事' }
  ]
});

const ENHANCED_JSON = JSON.stringify({
  intro: '错峰游杭州正当时！直飞2小时即达，西湖烟雨配龙井茶香，给你安排得明明白白～',
  transportNote: '推荐早班直飞，下午就能开始逛西湖',
  dayTips: [
    { day: 1, tip: '西湖建议清晨先到断桥，人少景美' },
    { day: 2, tip: '灵隐寺下午香客多，建议上午早点去' }
  ],
  outfitNote: '12月杭州湿冷，记得带暖宝宝和防风外套',
  stories: ['白娘子与许仙在断桥借伞定情，千百年后你走过同一座桥……', '苏东坡疏浚西湖筑起苏堤，如今你在堤上散步，正是千年前他种下的柳。'],
  suggestions: [{ label: '换成5天慢慢玩', text: '从北京到杭州，5天，慢慢玩' }]
});

function makeFetch(scenario) {
  const calls = [];
  const impl = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    if (scenario === 'http500') {
      return { ok: false, status: 500, text: async () => 'mock server error' };
    }
    if (scenario === 'garbage') {
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: '抱歉，我没有听懂，请换一种说法～' } }], usage: { total_tokens: 1 }, model: 'mock' })
      };
    }
    const callNo = calls.length;
    const content = callNo === 1 ? PLAN_JSON : ENHANCED_JSON;
    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content } }],
        usage: { total_tokens: callNo === 1 ? 520 : 780 },
        model: 'mock-llm'
      })
    };
  };
  impl.calls = calls;
  return impl;
}

let passed = 0;
let failed = 0;
function assert(cond, label) {
  if (cond) {
    passed++;
    console.log('  ✅', label);
  } else {
    failed++;
    console.log('  ❌', label);
  }
}

async function main() {
  console.log('== 场景1：LLM plan-execute 成功链路 ==');
  {
    const fetchMock = makeFetch('success');
    global.fetch = fetchMock;
    const r = await agent.runAsync('从北京到杭州，12月20日出发，玩3天', {
      llmConfig: { baseURL: 'http://fake/v1', apiKey: 'sk-test', model: 'mock-llm' }
    });
    assert(r.ok === true, '整体 ok');
    assert(r.mode === 'llm', `mode 为 llm（实际: ${r.mode}）`);
    assert(fetchMock.calls.length === 2, `LLM 调用 2 次（plan + summarize）（实际: ${fetchMock.calls.length}）`);
    assert(Array.isArray(r.llm.plan) && r.llm.plan.length === 4, '计划含 4 个步骤');
    assert(r.llm.plan.every((p) => p.result === '成功'), '全部工具执行成功');
    assert(r.llm.plan[0].tool === 'plan_transport', '步骤1 为 plan_transport');
    assert(r.llm.intentOverridden === true, 'LLM 意图解析已覆盖');
    assert(r.llm.model === 'mock-llm', '记录模型名');
    assert(r.llm.usage === 1300, `token 统计正确（实际: ${r.llm.usage}）`);
    assert(r.intro.startsWith('错峰游杭州'), 'LLM 生成的开场总结已生效');
    assert(r.transport.llmNote === '推荐早班直飞，下午就能开始逛西湖', '交通 LLM 建议已合并');
    assert(r.itinerary.daily[0].llmTip === '西湖建议清晨先到断桥，人少景美', '每日 LLM 提示已合并');
    assert(r.weather.llmNote.includes('暖宝宝'), '天气 LLM 提示已合并');
    assert(r.culture.llmStories.length === 2, '文化 LLM 故事已合并');
    assert(r.suggestions[0].label === '换成5天慢慢玩', 'LLM 后续建议已生效');
    // summarize 阶段拿到的是真实工具数据
    const sumMsg = fetchMock.calls[1].body.messages[1].content;
    const hasFact = sumMsg.includes('[plan_transport]') && sumMsg.includes('直飞');
    if (!hasFact) console.log('    [DEBUG] summarize 消息内容:', sumMsg.slice(0, 400));
    assert(hasFact, 'summarize 提示词包含真实工具数据');
    // 结构字段仍是工具数据（LLM 不可篡改）
    assert(Array.isArray(r.transport.routes) && r.transport.routes.length >= 4, '路线结构来自工具');
    assert(r.parsed.departure.name === '北京' && r.parsed.destination.name === '杭州', '意图覆盖为 北京→杭州');
  }

  console.log('== 场景2：LLM 返回垃圾内容 → 回退规则 ==');
  {
    const fetchMock = makeFetch('garbage');
    global.fetch = fetchMock;
    const r = await agent.runAsync('从北京到杭州，12月20日出发，玩3天', {
      llmConfig: { baseURL: 'http://fake/v1', apiKey: 'sk-test', model: 'mock-llm' }
    });
    assert(r.ok === true, '整体 ok');
    assert(r.mode === 'rule', `mode 回退为 rule（实际: ${r.mode}）`);
    assert(typeof r.llmError === 'string' && r.llmError.length > 0, '记录了回退原因');
    assert(r.transport && r.transport.routes.length >= 4, '规则方案仍然完整可用');
  }

  console.log('== 场景3：LLM HTTP 500 → 回退规则 ==');
  {
    const fetchMock = makeFetch('http500');
    global.fetch = fetchMock;
    const r = await agent.runAsync('从北京到杭州，12月20日出发，玩3天', {
      llmConfig: { baseURL: 'http://fake/v1', apiKey: 'sk-test', model: 'mock-llm' }
    });
    assert(r.ok === true && r.mode === 'rule', '回退规则模式且可用');
    assert(String(r.llmError).includes('500'), '错误信息包含 HTTP 状态');
  }

  console.log('== 场景4：未配置 LLM → 规则模式，不发起 LLM 调用 ==');
  {
    let llmCalls = 0;
    global.fetch = async () => {
      llmCalls++;
      return { ok: true, json: async () => ({}) };
    };
    const r = await agent.runAsync('从北京到杭州，12月20日出发，玩3天');
    assert(r.ok === true && r.mode === 'rule', '规则模式');
    assert(llmCalls === 0, '未发起任何 LLM 请求');
    assert(!r.llm, '无 llm 字段');
  }

  console.log('== 场景5：骨架城市（深圳，景点为空）→ LLM 生成画像增强 ==');
  {
    const PROFILE_JSON = JSON.stringify({
      pinyin: 'shenzhen', province: '广东', coords: [114.06, 22.55],
      tagline: '创新之城', description: '从小渔村到先行示范区。',
      highlights: ['世界之窗', '莲花山公园'],
      food: [{ name: '沙井蚝', desc: '肥美鲜嫩' }, { name: '光明乳鸽', desc: '皮脆肉嫩' }],
      hotels: { budget: { name: '经济酒店', price: 300, desc: '出行方便' }, comfort: { name: '四星酒店', price: 650, desc: '配套完善' }, luxury: { name: '豪华酒店', price: 2200, desc: '海景' } },
      attractions: [
        { name: '世界之窗', type: '乐园', rating: 4.6, price: 220, hours: 4, slot: 'morning', desc: '微缩世界名胜。', story: '1994年开园，130多个世界名胜微缩于此。' },
        { name: '莲花山公园', type: '自然', rating: 4.7, price: 0, hours: 2, slot: 'morning', desc: '邓小平铜像广场。', story: '山顶矗立邓小平铜像，见证改革开放春天故事。' },
        { name: '深圳湾公园', type: '自然', rating: 4.7, price: 0, hours: 2.5, slot: 'afternoon', desc: '滨海长廊。', story: '15公里海岸线，对岸就是香港。' },
        { name: '大梅沙海滨公园', type: '自然', rating: 4.5, price: 0, hours: 3, slot: 'afternoon', desc: '免费海滨浴场。', story: '梅沙踏浪为深圳八景之一。' },
        { name: '中英街', type: '街区', rating: 4.3, price: 0, hours: 2, slot: 'morning', desc: '一街两制。', story: '250米长的街心界碑一侧深圳一侧香港。' },
        { name: '东门老街', type: '街区', rating: 4.3, price: 0, hours: 2.5, slot: 'evening', desc: '最早商业街。', story: '300多年历史，深圳商业传奇起点。' }
      ],
      culture: { history: '深圳设大鹏所城，1980年设立经济特区。', stories: ['蛇口第一炮。', '来了就是深圳人。'], customs: '移民之城，奋斗文化。', figures: ['袁庚'] }
    });
    const PLAN2_JSON = JSON.stringify({
      analysis: '用户从深圳去成都，需要全套方案',
      intent: { departure: '深圳', destination: '成都', date: '2026-09-20', days: 3, budget: 'comfort' },
      steps: [
        { tool: 'plan_transport', args: { from: '深圳', to: '成都' }, purpose: '规划交通' },
        { tool: 'get_weather_advice', args: { city: '成都', date: '2026-09-20', days: 3 }, purpose: '天气' },
        { tool: 'plan_itinerary', args: { city: '成都', date: '2026-09-20', days: 3, budget: 'comfort' }, purpose: '行程' },
        { tool: 'get_culture_stories', args: { city: '成都' }, purpose: '文化' }
      ]
    });
    const ENHANCED2_JSON = JSON.stringify({
      intro: '从深圳到成都，看熊猫吃火锅，行程已就绪！',
      transportNote: '建议直飞成都，约3小时，落地先吃顿火锅。',
      dayTips: [{ day: 1, tip: '大熊猫基地建议早上去，熊猫最活跃' }],
      outfitNote: '成都9月多雨微凉，记得带伞和薄外套。',
      stories: ['成都的茶馆里，盖碗茶一泡就是一下午……'],
      suggestions: [{ label: '换成5天慢慢玩', text: '从深圳到成都，5天，慢慢玩' }]
    });
    const seq = [PROFILE_JSON, PLAN2_JSON, ENHANCED2_JSON];
    let callIdx = 0;
    const fetchMock = async () => {
      const content = seq[Math.min(callIdx, seq.length - 1)];
      callIdx++;
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content } }], usage: { total_tokens: 600 }, model: 'mock-llm' })
      };
    };
    global.fetch = fetchMock;
    const r = await agent.runAsync('从深圳到成都，9月20号出发，玩3天', {
      llmConfig: { baseURL: 'http://fake/v1', apiKey: 'sk-test', model: 'mock-llm' }
    });
    assert(r.ok === true, '整体 ok');
    assert(r.mode === 'llm', `mode 为 llm（实际: ${r.mode}）`);
    assert(r.parsed.departure.name === '深圳' && r.parsed.destination.name === '成都', '解析出 深圳→成都');
    assert(r.llm && r.llm.cityData && r.llm.cityData.some((c) => c.name === '深圳'), '标注了 LLM 生成的城市资料（深圳）');
    assert(r.transport && r.transport.routes && r.transport.routes.length >= 1, '有交通方案');
    const segText = JSON.stringify(r.transport.routes.map((rt) => rt.segments));
    assert(segText.includes('深圳') && segText.includes('成都'), '交通方案包含 深圳→成都 段（动态城市已入网）');
    assert(r.itinerary && r.itinerary.cityName === '成都', '行程规划针对成都');
    assert(r.weather && r.weather.cityName === '成都', '天气针对成都');
    assert(r.culture && r.culture.cityName === '成都', '文化针对成都');
    assert(r.intro.includes('深圳到成都'), 'LLM 增强开场已生效');
    assert(callIdx === 3, `LLM 调用 3 次（profile/plan/enhance）（实际: ${callIdx}）`);
    // 骨架城市被增强后，内容已填充
    const sz = require('../data').getCity('shenzhen');
    assert(sz && sz.attractions && sz.attractions.length >= 6, '深圳骨架已被 LLM 画像增强（景点≥6）');
  }

  console.log('== 场景5b：完全库外城市（兰州）→ LLM 意图解析 + 动态生成 ==');
  {
    const INTENT_JSON = JSON.stringify({ departure: '兰州', destination: '成都', date: '2026-10-01', days: 3, budget: 'comfort' });
    const PROFILE_JSON = JSON.stringify({
      pinyin: 'lanzhou', province: '甘肃', coords: [103.83, 36.06],
      tagline: '黄河之都', description: '黄河穿城而过的西北重镇。',
      highlights: ['中山桥', '白塔山'],
      food: [{ name: '兰州牛肉面', desc: '一清二白三红四绿，天下第一面' }],
      hotels: { budget: { name: '经济酒店', price: 220, desc: '近黄河边' }, comfort: { name: '四星酒店', price: 450, desc: '市中心' }, luxury: { name: '豪华酒店', price: 1400, desc: '河景' } },
      attractions: [
        { name: '中山桥', type: '地标', rating: 4.6, price: 0, hours: 1.5, slot: 'morning', desc: '百年铁桥。', story: '1909年建成，黄河第一桥。' },
        { name: '白塔山公园', type: '自然', rating: 4.5, price: 0, hours: 2, slot: 'afternoon', desc: '俯瞰黄河。', story: '元代白塔，俯瞰兰州城。' },
        { name: '甘肃省博物馆', type: '博物馆', rating: 4.7, price: 0, hours: 2.5, slot: 'morning', desc: '铜奔马。', story: '镇馆之宝马踏飞燕。' },
        { name: '五泉山', type: '自然', rating: 4.4, price: 0, hours: 2, slot: 'afternoon', desc: '兰山脚下。', story: '传说霍去病鞭戳五泉。' },
        { name: '黄河母亲雕塑', type: '地标', rating: 4.4, price: 0, hours: 1, slot: 'afternoon', desc: '城市地标。', story: '1986年建成，黄河文化象征。' },
        { name: '正宁路夜市', type: '街区', rating: 4.5, price: 0, hours: 2, slot: 'night', desc: '西北小吃集散地。', story: '深夜食堂，牛奶鸡蛋醪糟必尝。' }
      ],
      culture: { history: '兰州是古丝绸之路重镇。', stories: ['金城汤池的传说。'], customs: '一碗牛肉面开启一天。', figures: ['霍去病'] }
    });
    const PLAN3_JSON = JSON.stringify({
      analysis: '兰州到成都',
      intent: { departure: '兰州', destination: '成都', date: '2026-10-01', days: 3, budget: 'comfort' },
      steps: [
        { tool: 'plan_transport', args: { from: '兰州', to: '成都' }, purpose: '交通' },
        { tool: 'get_weather_advice', args: { city: '成都', date: '2026-10-01', days: 3 }, purpose: '天气' },
        { tool: 'plan_itinerary', args: { city: '成都', date: '2026-10-01', days: 3, budget: 'comfort' }, purpose: '行程' }
      ]
    });
    const ENHANCED3_JSON = JSON.stringify({ intro: '从兰州到成都，跨越千年的旅程，安排好了！', transportNote: '高铁直达约7小时' });
    const seq = [INTENT_JSON, PROFILE_JSON, PLAN3_JSON, ENHANCED3_JSON];
    let callIdx = 0;
    global.fetch = async () => {
      const content = seq[Math.min(callIdx, seq.length - 1)];
      callIdx++;
      return { ok: true, json: async () => ({ choices: [{ message: { content } }], usage: { total_tokens: 600 }, model: 'mock-llm' }) };
    };
    const r = await agent.runAsync('从兰州到成都，10月1日出发，玩3天', {
      llmConfig: { baseURL: 'http://fake/v1', apiKey: 'sk-test', model: 'mock-llm' }
    });
    assert(r.ok === true && r.mode === 'llm', 'LLM 兜底成功');
    assert(r.parsed.departure.name === '兰州', '出发地 兰州（LLM 解析）');
    assert(r.llm.intentOverridden === true, '标注意图由 LLM 解析');
    assert(r.llm.cityData.some((c) => c.name === '兰州'), '标注兰州为 LLM 动态生成');
    assert(r.transport && r.transport.routes.length >= 1, '交通方案存在');
    assert(callIdx === 4, `LLM 调用 4 次（intent/profile/plan/enhance）（实际: ${callIdx}）`);
  }

  console.log('== 场景6：LLM 画像残缺（缺 climate/coords）→ 内置骨架兜底 ==');
  {
    const BAD_PROFILE = JSON.stringify({ pinyin: 'tianjin', tagline: '哏儿都', description: '一座有故事的城市。' }); // 缺 coords/climate/food/hotels/attractions/culture
    const PLAN4_JSON = JSON.stringify({
      analysis: '天津到北京',
      intent: { departure: '天津', destination: '北京', date: '2026-10-01', days: 2, budget: 'comfort' },
      steps: [
        { tool: 'plan_transport', args: { from: '天津', to: '北京' }, purpose: '交通' },
        { tool: 'get_weather_advice', args: { city: '北京', date: '2026-10-01', days: 2 }, purpose: '天气' },
        { tool: 'plan_itinerary', args: { city: '北京', date: '2026-10-01', days: 2, budget: 'comfort' }, purpose: '行程' }
      ]
    });
    const ENHANCED4_JSON = JSON.stringify({ intro: '天津到北京一日切换，安排好了！', transportNote: '高铁半小时即达' });
    const seq = [BAD_PROFILE, PLAN4_JSON, ENHANCED4_JSON];
    let callIdx = 0;
    global.fetch = async () => {
      const content = seq[Math.min(callIdx, seq.length - 1)];
      callIdx++;
      return { ok: true, json: async () => ({ choices: [{ message: { content } }], usage: { total_tokens: 500 }, model: 'mock-llm' }) };
    };
    const r = await agent.runAsync('从天津到北京，10月1日出发，玩2天', {
      llmConfig: { baseURL: 'http://fake/v1', apiKey: 'sk-test', model: 'mock-llm' }
    });
    assert(r.ok === true && r.mode === 'llm', 'LLM 兜底成功');
    assert(r.parsed.departure.name === '天津', '出发地 天津');
    assert(r.weather && r.weather.cityName === '北京', '天气正常');
    assert(r.itinerary && r.itinerary.daily && r.itinerary.daily.length === 2, '行程 2 天正常生成');
    assert(callIdx === 3, `LLM 调用 3 次（profile/plan/enhance）（实际: ${callIdx}）`);
  }

  console.log(`\n结果：通过 ${passed} / ${passed + failed}`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error('[LLM-TEST 异常]', e);
  process.exit(1);
});
