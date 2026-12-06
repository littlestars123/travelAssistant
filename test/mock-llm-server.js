/**
 * Mock LLM 服务（开发/演示用，无需真实 API key）
 * 模拟 OpenAI 兼容 /v1/chat/completions，按请求类型返回预设结果：
 *  - 意图解析（含"提取旅行意图"）  → INTENT JSON
 *  - 城市画像（含"核心旅游资料"）  → PROFILE JSON（内置深圳等常用城市画像）
 *  - 执行计划（含"请完成两件事"）  → PLAN JSON（从用户输入解析参数）
 *  - 综合增强（其他）              → ENHANCED JSON
 *
 * 启动：node test/mock-llm-server.js （默认端口 3999）
 * 页面 ⚙️ 设置：Base URL http://127.0.0.1:3999/v1，API Key 任意，模型 mock-llm
 */
'use strict';

const http = require('http');

const ENHANCED_JSON = {
  intro: '行程已经为你安排好啦！交通、行程、天气、文化四条线全部就绪——出行前记得看好天气，穿对衣服，玩得开心～',
  transportNote: '时间优先选直飞或高铁直达，预算敏感可选夕发朝至卧铺，省一晚住宿费。',
  dayTips: [
    { day: 1, tip: '第一天别安排太满，先适应环境，下午再开始逛核心景点' },
    { day: 2, tip: '热门景点建议赶早场，避开人流高峰' }
  ],
  outfitNote: '出发前再看一眼目的地气温，按推荐分档准备衣物，早晚温差大的地方记得带件薄外套。',
  stories: [
    '每座城都有它的故事：千百年前文人墨客在此留下诗篇，如今你脚下的青石板，或许正是他们当年走过的那一块。旅行的意义，就是与历史不期而遇。',
    '当地的老街、老字号与老手艺，都是城市最鲜活的注脚。吃一碗当地人排队的早餐，比打卡网红店更接近这座城的灵魂。'
  ],
  suggestions: [
    { label: '再帮我细排下每天的交通', text: '请把每天的市内交通也详细排一下' },
    { label: '换一种预算标准', text: '把方案换成经济型预算重新排一遍' }
  ]
};

// 内置常用城市画像（演示用；真实 LLM 会动态生成）
const PROFILES = {
  深圳: {
    pinyin: 'shenzhen', province: '广东', coords: [114.06, 22.55],
    tagline: '创新之城 · 改革窗口',
    description: '从小渔村到中国特色社会主义先行示范区，40 年创造世界城市发展奇迹，山海城交融的现代都市。',
    highlights: ['世界之窗', '深圳湾公园', '莲花山公园', '大梅沙海滨公园', '中英街'],
    climate: { hi: [19, 20, 22, 25, 28, 30, 32, 32, 31, 28, 24, 21], lo: [13, 14, 16, 20, 23, 25, 26, 26, 25, 22, 18, 14], rain: [7, 10, 13, 14, 17, 18, 15, 16, 13, 7, 6, 6], note: '亚热带海洋性气候，10-3月最舒适；夏季炎热多台风' },
    food: [
      { name: '沙井蚝', desc: '深圳名产，肥美鲜嫩，炭烧蚝配蒜蓉是夜宵之王' },
      { name: '光明乳鸽', desc: '皮脆肉嫩汁水足，光明招待所是金字招牌' },
      { name: '椰子鸡火锅', desc: '椰青水涮文昌鸡，清甜鲜爽，深圳人的治愈火锅' },
      { name: '广式肠粉', desc: '清晨一碗石磨肠粉，配例汤，唤醒深圳的早晨' }
    ],
    hotels: {
      budget: { name: '福田/罗湖经济型酒店', price: 300, desc: '地铁沿线，出行方便' },
      comfort: { name: '南山科技园/福田CBD四星酒店', price: 650, desc: '商务区核心，配套完善' },
      luxury: { name: '深圳鹏瑞莱佛士/丽思卡尔顿', price: 2200, desc: '云端海景，尽览深圳湾' }
    },
    attractions: [
      { name: '世界之窗', type: '乐园', rating: 4.6, price: 220, hours: 4, slot: 'morning', desc: '微缩世界名胜景区，一天"环游世界"。', story: '世界之窗1994年开园，将埃菲尔铁塔、金字塔、悉尼歌剧院等 130 多个世界名胜按比例微缩于此。夜晚的埃菲尔铁塔灯光秀与烟花，是深圳几代人的青春记忆。' },
      { name: '深圳湾公园', type: '自然', rating: 4.7, price: 0, hours: 2.5, slot: 'afternoon', desc: '滨海长廊骑行道，红树林与城市天际线同框。', story: '深圳湾公园沿着 15 公里海岸线铺开，对岸就是香港。傍晚看夕阳沉入深圳湾，白鹭在红树林间起落，是这座城市最温柔的"出海口"。' },
      { name: '莲花山公园', type: '自然', rating: 4.7, price: 0, hours: 2, slot: 'morning', desc: '邓小平铜像广场俯瞰福田CBD，深圳城市原点。', story: '莲花山顶矗立着邓小平大步向前的铜像，2000 年落成。登顶北望，市民中心与平安金融中心一字排开——这座公园见证了中国改革开放"春天的故事"。' },
      { name: '大梅沙海滨公园', type: '自然', rating: 4.5, price: 0, hours: 3, slot: 'afternoon', desc: '免费开放的海滨浴场，沙滩、栈道、海风。', story: '大梅沙是深圳最受欢迎的海滨浴场，"梅沙踏浪"为深圳八景之一。夏季这里人潮涌动，冲浪、沙雕、海上摩托让海岸线沸腾。' },
      { name: '中英街', type: '街区', rating: 4.3, price: 0, hours: 2, slot: 'morning', desc: '"一街两制"的历史印记，免税购物街。', story: '中英街长 250 米，却是一国两制的生动见证——街心界碑一侧是深圳、一侧是香港。它曾是走私与淘金的代名词，如今成为历史教育与免税购物的热门地。' },
      { name: '东门老街', type: '街区', rating: 4.3, price: 0, hours: 2.5, slot: 'evening', desc: '深圳最早最旺的商业街，市井烟火与潮牌并存。', story: '东门老街有 300 多年历史，是深圳最早的商业中心。从"深圳墟"到步行街，这里浓缩了特区从小渔村到国际都市的商业传奇，夜晚霓虹与美食摊让人流连。' },
      { name: '深圳博物馆', type: '博物馆', rating: 4.7, price: 0, hours: 2.5, slot: 'morning', desc: '了解深圳从小渔村到经济特区的"深圳速度"。', story: '深圳博物馆用大量实物与影像，讲述 1979 年蛇口开山炮响后，深圳如何用 40 年时间从边陲小镇成长为人口超千万的现代化大都市——"时间就是金钱，效率就是生命"。' },
      { name: '欢乐谷', type: '乐园', rating: 4.6, price: 260, hours: 6, slot: 'flex', desc: '大型主题乐园，过山车与水上乐园嗨翻全天。', story: '深圳欢乐谷 1998 年开园，是华侨城系主题乐园的旗舰。亚洲首座悬挂式过山车"雪山飞龙"、水上乐园的巨浪，让"欢乐"成为深圳的城市表情。' }
    ],
    culture: {
      history: '深圳古属百越之地，明代设大鹏所城，是明清海防重镇。1979 年建市、1980 年设立经济特区，成为中国改革开放的窗口与试验田，创造了举世瞩目的"深圳速度"。',
      stories: [
        '1979 年蛇口工业区炸响"中国改革开放第一炮"，那句"时间就是金钱，效率就是生命"的口号从此响彻全国。',
        '大鹏所城是深圳别称"鹏城"的由来，这座 600 年海防古城走出了赖恩爵等抗英名将，是深圳历史的根脉。',
        '1980 年深圳经济特区设立，2 万基建工程兵南下拓荒，华强北从一片稻田变成"中国电子第一街"。'
      ],
      customs: '深圳是移民之城，"来了就是深圳人"是最动人的城市口号；华强北电子市场、南山科技园与"咖啡+加班"的奋斗文化并存；周末去深圳湾看海、爬梧桐山是本地人的生活方式。',
      figures: ['邓小平（经济特区缔造者）', '袁庚（蛇口之父）', '马化腾（腾讯创始人）']
    }
  },
  天津: {
    pinyin: 'tianjin', province: '天津', coords: [117.19, 39.13],
    tagline: '九河下梢 · 哏儿都',
    description: '中西合璧的百年老城，五大道万国建筑与相声茶馆里的天津味儿。',
    highlights: ['五大道', '古文化街', '意式风情区', '天津之眼', '瓷房子'],
    climate: { hi: [2, 5, 11, 19, 25, 29, 31, 30, 26, 19, 10, 4], lo: [-7, -4, 1, 9, 15, 20, 23, 22, 16, 9, 1, -5], rain: [3, 3, 4, 5, 7, 9, 12, 10, 7, 4, 4, 3], note: '四季分明，春秋最佳，冬季干冷' },
    food: [{ name: '狗不理包子', desc: '皮薄馅大十八个褶，天津三绝之首' }, { name: '煎饼果子', desc: '绿豆面摊饼卷果子，天津人的早餐灵魂' }, { name: '耳朵眼炸糕', desc: '外酥里糯，糯米红豆馅，百年老味' }, { name: '十八街麻花', desc: '酥脆香甜，天津伴手礼之王' }],
    hotels: { budget: { name: '和平区经济型酒店', price: 260, desc: '近五大道，出行方便' }, comfort: { name: '市中心四星酒店', price: 520, desc: '海河边，看夜景方便' }, luxury: { name: '天津丽思卡尔顿', price: 1600, desc: '英式庄园风格，奢华体验' } },
    attractions: [
      { name: '五大道', type: '街区', rating: 4.7, price: 0, hours: 3, slot: 'afternoon', desc: '万国建筑博览苑，小洋楼里藏着半部民国史。', story: '五大道是英租界时期形成的别墅区，保存 2200 多栋小洋楼，汇聚英法意德西等各国建筑风格。这里曾住过张学良、顾维钧等政要名流，骑行其间，恍如穿越回民国天津。' },
      { name: '天津之眼', type: '地标', rating: 4.6, price: 70, hours: 1.5, slot: 'night', desc: '海河上的摩天轮，转一圈看津城夜景。', story: '天津之眼建在永乐桥之上，直径 110 米，是世界唯一建在桥上的摩天轮。夜晚华灯初上，摩天轮缓缓升起，海河两岸的灯火尽收眼底。' },
      { name: '古文化街', type: '街区', rating: 4.5, price: 0, hours: 2, slot: 'evening', desc: '泥人张、杨柳青年画，老天津的味道。', story: '古文化街是天津民俗文化聚集地，泥人张彩塑、杨柳青年画、风筝魏风筝三大民间工艺在此扎根，天后宫的香火延续数百年。' },
      { name: '意式风情区', type: '街区', rating: 4.5, price: 0, hours: 2, slot: 'afternoon', desc: '亚洲唯一意大利建筑风貌街区。', story: '意式风情区曾是意大利租界，保存 200 余栋意式建筑，梁启超"饮冰室"书斋就在其中。马可波罗广场的雕塑与红砖洋楼，让人仿佛置身欧洲小镇。' },
      { name: '瓷房子', type: '地标', rating: 4.4, price: 50, hours: 1.5, slot: 'morning', desc: '用古瓷片镶嵌的法式洋楼，梦幻奇观。', story: '瓷房子由张连志历时多年，用 7 亿多片古瓷片、数千件瓷器与石雕镶嵌而成，被誉为"中国古瓷博物馆"，是天津最魔幻的建筑。' },
      { name: '国家海洋博物馆', type: '博物馆', rating: 4.8, price: 0, hours: 3, slot: 'morning', desc: '海上故宫，从远古海洋到极地探险。', story: '国家海洋博物馆坐落滨海新区，外形如跃出水面的鲸鱼。馆内展陈从寒武纪生命大爆发到"雪龙号"极地科考，是了解海洋文明的最佳课堂。' }
    ],
    culture: { history: '天津是北方最大的港口城市，1860 年开埠后九国租界林立，中西文化在此碰撞，素有"九河下梢天津卫，三道浮桥两道关"之说，也是中国相声艺术的重镇。', stories: ['天津卫的"卫"源自明代设卫戍边，"天津"意为"天子渡口"，明成祖朱棣由此渡河南下夺得帝位。', '清末天津是洋务运动重镇，李鸿章在此创办北洋水师与机器局；民国时成为北方金融中心。'], customs: '天津人爱"哏儿"，相声茶馆里喝大碗茶听段子是日常；"借钱吃海货，不算不会过"道尽天津人对海鲜的痴迷；煎饼果子是早餐信仰。', figures: ['霍元甲（精武门）', '梁启超（饮冰室主人）', '李叔同（弘一法师）', '马三立（相声大师）'] }
  }
};

function getProfile(name) {
  return PROFILES[name] || {
    pinyin: 'demo', province: '', coords: [113.3, 23.1],
    tagline: '演示城市',
    description: `${name}是一座值得探索的城市（mock 画像）。`,
    highlights: ['城市地标', '历史文化街区', '自然风光'],
    climate: { hi: [20, 21, 23, 26, 29, 31, 33, 33, 31, 28, 24, 21], lo: [12, 13, 15, 18, 21, 24, 26, 26, 24, 20, 16, 13], rain: [6, 7, 9, 10, 12, 14, 13, 13, 10, 7, 6, 5], note: '气候温和，四季皆宜' },
    food: [{ name: '当地名小吃', desc: '风味独特，值得一试' }, { name: '招牌菜', desc: '本地人推荐' }],
    hotels: { budget: { name: '经济型酒店', price: 240, desc: '性价比之选' }, comfort: { name: '舒适型酒店', price: 480, desc: '位置方便' }, luxury: { name: '豪华酒店', price: 1500, desc: '高品质服务' } },
    attractions: [
      { name: `${name}城市地标`, type: '地标', rating: 4.5, price: 50, hours: 2, slot: 'morning', desc: '城市名片，值得打卡。', story: '作为城市地标，它见证了城市的变迁与发展。' },
      { name: `${name}历史街区`, type: '街区', rating: 4.4, price: 0, hours: 2, slot: 'afternoon', desc: '漫步老街，感受市井烟火。', story: '老街区保留着城市最鲜活的记忆。' },
      { name: `${name}自然公园`, type: '自然', rating: 4.5, price: 0, hours: 2, slot: 'afternoon', desc: '城市绿肺，休闲放松。', story: '公园是本地人最爱的休闲去处。' },
      { name: `${name}博物馆`, type: '博物馆', rating: 4.5, price: 0, hours: 2, slot: 'morning', desc: '了解城市历史与文化。', story: '博物馆收藏着这座城市的前世今生。' },
      { name: `${name}夜市`, type: '街区', rating: 4.3, price: 0, hours: 2, slot: 'night', desc: '美食与烟火气。', story: '夜市是城市夜晚最热闹的地方。' },
      { name: `${name}滨江/湖畔景区`, type: '自然', rating: 4.4, price: 0, hours: 2, slot: 'afternoon', desc: '亲水休闲好去处。', story: '水岸风光让人心旷神怡。' }
    ],
    culture: { history: `${name}有着悠久的历史与独特的城市文化。`, stories: ['当地流传着许多动人的传说。', '老街古巷承载着城市的记忆。'], customs: '当地民俗风情独特，值得体验。', figures: ['当地历史名人'] }
  };
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.includes('/chat/completions')) {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let parsed = {};
      try {
        parsed = JSON.parse(body);
      } catch (e) { /* ignore */ }
      const messages = parsed.messages || [];
      const lastUser = [...messages].reverse().find((m) => m.role === 'user');
      const userContent = lastUser ? lastUser.content : '';
      let content;
      let kind = 'ENHANCE';
      if (userContent.includes('提取旅行意图')) {
        kind = 'INTENT';
        content = JSON.stringify(buildIntent(userContent));
      } else if (userContent.includes('核心旅游资料')) {
        kind = 'PROFILE';
        const name = (userContent.match(/「(.+?)」/) || [])[1] || '深圳';
        content = JSON.stringify(getProfile(name));
      } else if (userContent.includes('请完成两件事')) {
        kind = 'PLAN';
        content = JSON.stringify(buildPlan(userContent));
      } else {
        content = JSON.stringify(ENHANCED_JSON);
      }
      console.log(`[mock-llm] ${kind} 请求（用户内容前60字: ${userContent.slice(0, 60).replace(/\n/g, ' ')}）`);
      const payload = {
        id: 'mock-llm-response', object: 'chat.completion', model: 'mock-llm',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 400, completion_tokens: 200, total_tokens: 600 }
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    });
    return;
  }
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, name: 'mock-llm' }));
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

/** 意图解析：从用户输入提取出发地/目的地/日期/天数/预算 */
function buildIntent(userContent) {
  // 只解析"用户需求："之后的内容，避免 prompt 中的示例/工具说明干扰
  const needText = (userContent.split('用户需求：')[1] || userContent).split('\n')[0];
  const cityNames = ['北京', '上海', '广州', '成都', '重庆', '西安', '武汉', '杭州', '南京', '长沙', '青岛', '大连', '厦门', '香港', '三亚', '哈尔滨', '昆明', '大理', '桂林', '拉萨', '深圳', '天津', '苏州', '郑州', '沈阳', '福州', '济南', '贵阳', '合肥', '海口', '兰州', '珠海', '东莞', '佛山', '南宁', '南昌', '石家庄', '太原', '无锡', '宁波'];
  // 优先用"从X到Y"方向结构；其次按出现顺序
  let from = null;
  let to = null;
  let m = needText.match(/(?:从|由)\s*([^\s，。,.、到去至→\-]{2,8})\s*(?:到|去|至|→|->|⇒)\s*([^\s，。,.、]{2,8})/);
  if (m) {
    from = m[1];
    to = m[2];
  }
  const found = cityNames
    .filter((c) => needText.includes(c))
    .sort((a, b) => needText.indexOf(a) - needText.indexOf(b));
  if (!from && found.length) from = found[0];
  if (!to && found.length) to = found[found.length - 1];
  // 用城市列表校正/兜底
  const inList = (name) => cityNames.find((c) => name && name.includes(c));
  const f = inList(from) || (found.length ? found[0] : from);
  const t = inList(to) || (found.length ? found[found.length - 1] : to);
  let date = null;
  m = needText.match(/(\d{1,2})月(\d{1,2})日/);
  if (m) {
    const now = new Date();
    let y = now.getFullYear();
    const d = new Date(y, +m[1] - 1, +m[2]);
    if (d < now) y += 1;
    date = `${y}-${String(+m[1]).padStart(2, '0')}-${String(+m[2]).padStart(2, '0')}`;
  }
  m = needText.match(/(\d{1,2})\s*天/);
  const days = m ? Math.min(5, Math.max(1, +m[1])) : 3;
  const budget = needText.includes('经济') ? 'budget' : needText.includes('豪华') ? 'luxury' : 'comfort';
  return { departure: f || null, destination: t || null, date, days, budget };
}

/** 执行计划：从用户输入提取参数填入工具调用 */
function buildPlan(userContent) {
  const intent = buildIntent(userContent);
  const from = intent.departure || '';
  const to = intent.destination || '';
  return {
    analysis: `用户想去${to}旅行，已解析：出发地${from}、目的地${to}、${intent.date || '未指定日期'}、${intent.days}天、${intent.budget}档预算`,
    intent,
    steps: [
      { tool: 'plan_transport', args: { from, to }, purpose: '规划交通路线（含多种交通方式组合）' },
      { tool: 'get_weather_advice', args: { city: to, date: intent.date, days: intent.days }, purpose: '查询目的地天气与穿搭建议' },
      { tool: 'plan_itinerary', args: { city: to, date: intent.date, days: intent.days, budget: intent.budget }, purpose: '安排逐日行程、食宿与预算' },
      { tool: 'get_culture_stories', args: { city: to }, purpose: '准备历史文化故事与景点介绍' }
    ]
  };
}

const PORT = process.env.MOCK_LLM_PORT || 3999;
server.listen(PORT, () => {
  console.log(`🧪 Mock LLM 服务已启动: http://127.0.0.1:${PORT}/v1 (模型: mock-llm，内置城市画像: 深圳/天津)`);
});
