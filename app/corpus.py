"""内置旅行知识语料：景点、美食、酒店、文化片段。

参考 ai-travel-agent 的 corpus 配置方式，启动时导入并增强城市数据。
"""

from __future__ import annotations

from typing import Any

# ---- 官方可信来源登记（参考 data_registry）----
OFFICIAL_SITES = {
    "故宫博物院": "https://www.dpm.org.cn",
    "八达岭长城": "https://www.badaling.cn",
    "颐和园": "https://www.summerpalace-china.com",
    "天坛公园": "https://www.tiantanpark.com",
    "成都大熊猫繁育研究基地": "https://www.panda.org.cn",
    "秦始皇兵马俑": "https://www.bmy.com.cn",
    "上海迪士尼乐园": "https://www.shanghaidisneyresort.com",
    "布达拉宫": "https://potalapalace.cn",
    "苏州拙政园": "https://www.zhuozhengyuan.com",
}

LEVEL_LABELS = {
    "S": "官方实时",
    "A": "官方预约",
    "B": "参考",
    "C": "估算",
    "D": "用户反馈",
}


def official_site(name: str) -> str:
    if not name:
        return ""
    for key, url in OFFICIAL_SITES.items():
        if key in name or name in key:
            return url
    return ""


def level_label(level: str) -> str:
    return LEVEL_LABELS.get(level, "参考")


# ---- 酒店目录：按城市 + 档位 ----
HOTELS_CATALOG: dict[str, dict[str, dict[str, Any]]] = {
    "北京": {
        "budget": {"name": "前门/珠市口连锁快捷酒店", "price": 260, "desc": "地铁直达故宫天安门", "area": "前门", "stars": 3, "room_type": "大床房"},
        "comfort": {"name": "王府井/东单四星酒店", "price": 520, "desc": "步行可达故宫、王府井", "area": "王府井", "stars": 4, "room_type": "高级双床"},
        "luxury": {"name": "王府井文华东方", "price": 1800, "desc": "紫禁城景观，管家服务", "area": "王府井", "stars": 5, "room_type": "豪华客房"},
    },
    "上海": {
        "budget": {"name": "南京路/人民广场经济酒店", "price": 280, "desc": "市中心核心，地铁便利", "area": "人民广场", "stars": 3, "room_type": "标准大床"},
        "comfort": {"name": "外滩/陆家嘴四星酒店", "price": 620, "desc": "江景与商圈兼得", "area": "外滩", "stars": 4, "room_type": "江景双床"},
        "luxury": {"name": "外滩半岛/和平饭店", "price": 2200, "desc": "百年外滩地标奢华体验", "area": "外滩", "stars": 5, "room_type": "行政套房"},
    },
    "杭州": {
        "budget": {"name": "武林广场经济连锁", "price": 240, "desc": "交通便利，性价比高", "area": "武林广场", "stars": 3, "room_type": "标准间"},
        "comfort": {"name": "西湖大道四星酒店", "price": 540, "desc": "步行可达西湖，湖景房优先", "area": "西湖", "stars": 4, "room_type": "湖景房"},
        "luxury": {"name": "西湖国宾馆/安缦法云", "price": 2600, "desc": "西湖景区内静谧奢华", "area": "西湖", "stars": 5, "room_type": "园景套房"},
    },
    "成都": {
        "budget": {"name": "春熙路经济酒店", "price": 220, "desc": "商圈核心，小吃密集", "area": "春熙路", "stars": 3, "room_type": "大床房"},
        "comfort": {"name": "宽窄巷子/太古里四星", "price": 480, "desc": "人文街区，夜生活方便", "area": "太古里", "stars": 4, "room_type": "精品双床"},
        "luxury": {"name": "博舍/尼依格罗", "price": 1600, "desc": "设计型奢华酒店", "area": "太古里", "stars": 5, "room_type": "豪华客房"},
    },
    "三亚": {
        "budget": {"name": "大东海经济酒店", "price": 260, "desc": "近海，出行方便", "area": "大东海", "stars": 3, "room_type": "海景标准"},
        "comfort": {"name": "亚龙湾四星度假酒店", "price": 780, "desc": "私属沙滩，亲子友好", "area": "亚龙湾", "stars": 4, "room_type": "园景房"},
        "luxury": {"name": "亚特兰蒂斯/丽思卡尔顿", "price": 2400, "desc": "一站式海岛度假", "area": "海棠湾", "stars": 5, "room_type": "海景套房"},
    },
    "西安": {
        "budget": {"name": "回民街/钟楼快捷酒店", "price": 240, "desc": "步行可达钟鼓楼回民街", "area": "钟楼", "stars": 3, "room_type": "标准大床"},
        "comfort": {"name": "南门/大雁塔四星酒店", "price": 480, "desc": "紧邻城墙与大唐不夜城", "area": "大雁塔", "stars": 4, "room_type": "高级双床"},
        "luxury": {"name": "曲江W/索菲特传奇", "price": 1600, "desc": "大唐不夜城畔，夜景无敌", "area": "曲江", "stars": 5, "room_type": "行政客房"},
    },
    "广州": {
        "budget": {"name": "北京路经济酒店", "price": 230, "desc": "老城核心，美食密集", "area": "北京路", "stars": 3, "room_type": "标准间"},
        "comfort": {"name": "珠江新城四星酒店", "price": 520, "desc": "CBD，近广州塔", "area": "珠江新城", "stars": 4, "room_type": "城景双床"},
        "luxury": {"name": "广州四季/瑰丽", "price": 1700, "desc": "云端江景奢华", "area": "珠江新城", "stars": 5, "room_type": "江景套房"},
    },
    "重庆": {
        "budget": {"name": "解放碑经济酒店", "price": 220, "desc": "山城核心，夜景方便", "area": "解放碑", "stars": 3, "room_type": "大床房"},
        "comfort": {"name": "洪崖洞/江北嘴四星", "price": 460, "desc": "江景与商圈兼得", "area": "江北嘴", "stars": 4, "room_type": "江景房"},
        "luxury": {"name": "丽晶/悦榕庄", "price": 1500, "desc": "两江交汇景观酒店", "area": "江北嘴", "stars": 5, "room_type": "行政套房"},
    },
    "哈尔滨": {
        "budget": {"name": "中央大街经济酒店", "price": 240, "desc": "步行可达中央大街", "area": "中央大街", "stars": 3, "room_type": "标准大床"},
        "comfort": {"name": "松花江畔四星酒店", "price": 480, "desc": "江景，冬季观冰灯方便", "area": "松花江畔", "stars": 4, "room_type": "江景双床"},
        "luxury": {"name": "香格里拉/松北皇冠", "price": 1400, "desc": "高端暖冬体验", "area": "松北", "stars": 5, "room_type": "豪华客房"},
    },
    "厦门": {
        "budget": {"name": "中山路经济酒店", "price": 250, "desc": "老城骑楼，小吃丰富", "area": "中山路", "stars": 3, "room_type": "标准间"},
        "comfort": {"name": "曾厝垵/环岛路四星", "price": 520, "desc": "近海，文艺氛围浓", "area": "环岛路", "stars": 4, "room_type": "海景房"},
        "luxury": {"name": "鼓浪屿/艾美度假", "price": 1600, "desc": "海岛度假体验", "area": "鼓浪屿", "stars": 5, "room_type": "海景套房"},
    },
    "青岛": {
        "budget": {"name": "栈桥经济酒店", "price": 230, "desc": "老城近海，德式街区", "area": "栈桥", "stars": 3, "room_type": "标准大床"},
        "comfort": {"name": "八大关/五四广场四星", "price": 500, "desc": "海滨风景线", "area": "八大关", "stars": 4, "room_type": "海景双床"},
        "luxury": {"name": "涵碧楼/香格里拉", "price": 1500, "desc": "海景奢华度假", "area": "浮山湾", "stars": 5, "room_type": "行政海景"},
    },
    "大理": {
        "budget": {"name": "古城人民路客栈", "price": 180, "desc": "古城核心，文艺小店多", "area": "古城", "stars": 3, "room_type": "客栈大床"},
        "comfort": {"name": "洱海门精品客栈", "price": 420, "desc": "近洱海，观景方便", "area": "洱海门", "stars": 4, "room_type": "观景房"},
        "luxury": {"name": "洱海边海景度假酒店", "price": 1200, "desc": "一线海景，日出绝佳", "area": "洱海", "stars": 5, "room_type": "海景套房"},
    },
    "桂林": {
        "budget": {"name": "象山/中心广场经济酒店", "price": 200, "desc": "市中心，出行方便", "area": "象山", "stars": 3, "room_type": "标准间"},
        "comfort": {"name": "漓江边四星酒店", "price": 420, "desc": "近两江四湖，夜景好", "area": "漓江", "stars": 4, "room_type": "江景房"},
        "luxury": {"name": "阳朔悦榕庄/香格里拉", "price": 1300, "desc": "山水画卷中的度假", "area": "阳朔", "stars": 5, "room_type": "山水套房"},
    },
    "昆明": {
        "budget": {"name": "翠湖经济酒店", "price": 200, "desc": "近翠湖与云大", "area": "翠湖", "stars": 3, "room_type": "标准大床"},
        "comfort": {"name": "南屏街/滇池四星", "price": 420, "desc": "商圈与滇池兼顾", "area": "南屏街", "stars": 4, "room_type": "高级双床"},
        "luxury": {"name": "滇池高尔夫/洲际", "price": 1200, "desc": "湖景度假", "area": "滇池", "stars": 5, "room_type": "湖景套房"},
    },
    "拉萨": {
        "budget": {"name": "八廓街经济客栈", "price": 220, "desc": "老城核心，近大昭寺", "area": "八廓街", "stars": 3, "room_type": "藏式大床"},
        "comfort": {"name": "布达拉宫观景四星", "price": 480, "desc": "供氧房可选，位置佳", "area": "城关", "stars": 4, "room_type": "供氧双床"},
        "luxury": {"name": "瑞吉/香格里拉拉萨", "price": 1400, "desc": "高原奢华，供氧完善", "area": "仙足岛", "stars": 5, "room_type": "豪华供氧房"},
    },
    "香港": {
        "budget": {"name": "旺角/佐敦经济酒店", "price": 420, "desc": "地铁上盖，购物方便", "area": "旺角", "stars": 3, "room_type": "紧凑大床"},
        "comfort": {"name": "尖沙咀四星酒店", "price": 880, "desc": "维港夜景，交通核心", "area": "尖沙咀", "stars": 4, "room_type": "城景房"},
        "luxury": {"name": "半岛/四季/文华东方", "price": 3200, "desc": "维港一线奢华", "area": "中环/尖沙咀", "stars": 5, "room_type": "海景套房"},
    },
}

# 骨架城市增强包（参考项目对 skeleton city 的 LLM 画像兜底，这里用确定性配置导入）
SKELETON_ENRICHMENT: dict[str, dict[str, Any]] = {
    "深圳": {
        "tagline": "创新之城 · 山海连城",
        "description": "从渔村到国际化都市，深圳兼具都市繁华与海滨休闲，莲花山、大梅沙与华侨城各具特色。",
        "highlights": ["世界之窗", "大梅沙海滨", "莲花山公园", "华侨城创意园", "深圳湾公园"],
        "food": [
            {"name": "光明乳鸽", "desc": "皮脆肉嫩，深圳经典名菜"},
            {"name": "沙井蚝", "desc": "鲜美肥厚，可烧烤或煲汤"},
            {"name": "椰子鸡", "desc": "清甜椰香火锅，本地聚餐首选"},
            {"name": "肠粉", "desc": "广式早茶代表，滑嫩鲜香"},
            {"name": "海鲜大排档", "desc": "蛇口/南澳现捞现做"},
        ],
        "attractions": [
            {"name": "世界之窗", "type": "主题", "rating": 4.5, "price": 120, "hours": 4, "slot": "morning", "desc": "汇集世界著名景观微缩版", "story": "1994年开园，是中国最早的主题公园之一，浓缩了全球百余处地标。"},
            {"name": "大梅沙海滨公园", "type": "自然", "rating": 4.4, "price": 0, "hours": 3, "slot": "afternoon", "desc": "免费开放的城市海滩", "story": "大梅沙与小梅沙并称深圳东海岸明珠，是市民夏日常去处。"},
            {"name": "莲花山公园", "type": "自然", "rating": 4.6, "price": 0, "hours": 2, "slot": "evening", "desc": "山顶广场俯瞰深圳CBD", "story": "山顶矗立改革开放总设计师铜像，是深圳精神地标。"},
            {"name": "华侨城创意文化园", "type": "街区", "rating": 4.3, "price": 0, "hours": 2, "slot": "afternoon", "desc": "旧厂房改造的艺术街区", "story": "由华侨城东部工业区改造，聚集独立书店、咖啡馆与设计工作室。"},
        ],
        "culture": {
            "history": "深圳原为宝安县渔村，1980年设立经济特区，短短数十年成为国际化创新型城市。",
            "stories": [
                "1984年，深圳国贸大厦‘三天一层楼’，诞生了‘深圳速度’。",
                "莲花山山顶广场见证了无数市民对改革开放的纪念与展望。",
            ],
            "customs": "春节前后有迎春花市；南澳渔民保留渔家婚礼与开渔节习俗。",
            "figures": ["袁庚", "任正非", "马化腾"],
        },
        "hotels": {
            "budget": {"name": "福田口岸经济酒店", "price": 260, "desc": "近口岸，过关方便", "area": "福田", "stars": 3, "room_type": "标准大床"},
            "comfort": {"name": "福田CBD四星酒店", "price": 560, "desc": "近会展中心，商务便利", "area": "福田", "stars": 4, "room_type": "高级双床"},
            "luxury": {"name": "深圳湾安达仕/瑞吉", "price": 1800, "desc": "湾区景观奢华", "area": "深圳湾", "stars": 5, "room_type": "海景套房"},
        },
    },
    "天津": {
        "tagline": "津门故里 · 洋楼与相声",
        "description": "近代租界洋楼与市井小吃共存，五大道、古文化街与海河夜景构成天津名片。",
        "highlights": ["五大道", "古文化街", "天津之眼", "瓷房子", "意式风情区"],
        "food": [
            {"name": "狗不理包子", "desc": "百年老字号，皮薄馅大"},
            {"name": "煎饼馃子", "desc": "天津早餐灵魂，绿豆面现摊"},
            {"name": "耳朵眼炸糕", "desc": "外酥里糯，豆沙香甜"},
            {"name": "锅巴菜", "desc": "本地早点，卤香浓郁"},
            {"name": "罾蹦鲤鱼", "desc": "酸甜酥脆，津菜代表"},
        ],
        "attractions": [
            {"name": "五大道", "type": "街区", "rating": 4.7, "price": 0, "hours": 3, "slot": "morning", "desc": "小洋楼博物馆，骑行最佳", "story": "五大道保留上千幢民国洋楼，曾居住众多名人，是近代史活化石。"},
            {"name": "古文化街", "type": "街区", "rating": 4.4, "price": 0, "hours": 2, "slot": "afternoon", "desc": "津门故里，泥人张与杨柳青年画", "story": "古文化街以天后宫为中心，是天津民俗与手工艺的集散地。"},
            {"name": "天津之眼摩天轮", "type": "地标", "rating": 4.6, "price": 70, "hours": 1.5, "slot": "evening", "desc": "建在桥上的摩天轮", "story": "海河上的天津之眼是世界上少见的桥上摩天轮，夜景尤为动人。"},
            {"name": "瓷房子", "type": "艺术", "rating": 4.2, "price": 50, "hours": 1.5, "slot": "afternoon", "desc": "古瓷片贴满的法式建筑", "story": "瓷房子用数亿古瓷片装饰而成，被称为中国古瓷博物馆。"},
        ],
        "culture": {
            "history": "天津自明代设卫，近代开埠后成为北方最大工商业城市，五大道与意风区见证百年风云。",
            "stories": [
                "杨柳青年画始于明末，‘家家会点染，户户善丹青’。",
                "相声在天津茶馆发扬光大，马三立等大师在此成名。",
            ],
            "customs": "正月十五逛娘娘宫、听相声、吃罾蹦鲤鱼是天津年俗。",
            "figures": ["霍元甲", "梁启超", "马三立", "曹禺"],
        },
        "hotels": {
            "budget": {"name": "意风区经济酒店", "price": 230, "desc": "近火车站，出行方便", "area": "意风区", "stars": 3, "room_type": "标准间"},
            "comfort": {"name": "五大道/海河四星", "price": 460, "desc": "洋楼区与海河景兼顾", "area": "和平区", "stars": 4, "room_type": "城景双床"},
            "luxury": {"name": "利顺德/丽思卡尔顿", "price": 1400, "desc": "百年历史与奢华并存", "area": "海河沿岸", "stars": 5, "room_type": "豪华客房"},
        },
    },
    "苏州": {
        "tagline": "园林之城 · 人间天堂",
        "description": "古典园林、小桥流水与苏式慢生活，拙政园与平江路是不可错过的江南韵味。",
        "highlights": ["拙政园", "平江路", "虎丘", "山塘街", "苏州博物馆"],
        "food": [
            {"name": "松鼠桂鱼", "desc": "苏帮菜代表，酸甜酥香"},
            {"name": "苏式汤面", "desc": "头汤面讲究浇头与时令"},
            {"name": "生煎包", "desc": "皮薄汁多，本地早餐"},
            {"name": "蟹壳黄", "desc": "酥脆咸香的茶点"},
            {"name": "桂花糖藕", "desc": "甜糯清香，时令小吃"},
        ],
        "attractions": [
            {"name": "拙政园", "type": "园林", "rating": 4.8, "price": 70, "hours": 3, "slot": "morning", "desc": "江南园林之母，水景精妙", "story": "拙政园始建于明正德年间，取晋潘岳‘拙者之为政’之意，是苏州园林巅峰之作。"},
            {"name": "平江路历史街区", "type": "街区", "rating": 4.6, "price": 0, "hours": 2.5, "slot": "afternoon", "desc": "水陆并行的古街", "story": "平江路是宋《平江图》所绘格局的活化石，河街相邻，保留原住民生活。"},
            {"name": "虎丘", "type": "古迹", "rating": 4.5, "price": 60, "hours": 2.5, "slot": "afternoon", "desc": "吴中第一名胜，云岩寺塔", "story": "苏东坡言‘到苏州不游虎丘，乃憾事也’。剑池传说与斜塔并称双绝。"},
            {"name": "山塘街", "type": "街区", "rating": 4.4, "price": 0, "hours": 2, "slot": "evening", "desc": "七里山塘，夜景迷人", "story": "白居易任苏州刺史时开凿山塘河，后世称‘神州第一古街’。"},
        ],
        "culture": {
            "history": "苏州建城2500余年，春秋吴国都城，明清为江南经济文化中心，园林与丝绸闻名天下。",
            "stories": [
                "拙政园由御史王献臣仕途失意后归隐所建，文徵明参与设计。",
                "唐伯虎点秋香的故事虽为演义，却让苏州园林多了几分浪漫色彩。",
            ],
            "customs": "听评弹、逛园林、吃时令（春碧螺秋大闸蟹）是苏州生活美学。",
            "figures": ["伍子胥", "范仲淹", "唐寅", "文徵明"],
        },
        "hotels": {
            "budget": {"name": "观前街经济酒店", "price": 220, "desc": "商圈核心，小吃多", "area": "观前街", "stars": 3, "room_type": "标准间"},
            "comfort": {"name": "平江路精品客栈", "price": 480, "desc": "古城水巷，步行游园", "area": "平江路", "stars": 4, "room_type": "园林景房"},
            "luxury": {"name": "金鸡湖凯宾斯基/书香", "price": 1400, "desc": "古典与现代兼得", "area": "金鸡湖", "stars": 5, "room_type": "湖景套房"},
        },
    },
    "郑州": {
        "tagline": "天地之中 · 黄帝故里",
        "description": "中原枢纽，少林寺与河南博物院展示厚重华夏文明。",
        "highlights": ["少林寺", "河南博物院", "黄帝故里", "二七塔", "嵩山"],
        "food": [
            {"name": "烩面", "desc": "河南头牌，汤浓面劲"},
            {"name": "胡辣汤", "desc": "早餐标配，胡香微辣"},
            {"name": "黄河大鲤鱼", "desc": "宴客硬菜，鲜嫩"},
            {"name": "蔡记蒸饺", "desc": "老字号，皮薄馅足"},
        ],
        "attractions": [
            {"name": "河南博物院", "type": "博物馆", "rating": 4.8, "price": 0, "hours": 3, "slot": "morning", "desc": "九大镇馆之宝，贾湖骨笛", "story": "贾湖骨笛距今约9000年，是世界上最早的吹奏乐器之一。"},
            {"name": "少林寺", "type": "古迹", "rating": 4.7, "price": 80, "hours": 5, "slot": "morning", "desc": "禅宗祖庭，武术圣地", "story": "达摩面壁九年，少林武术名扬天下，‘天下武功出少林’。"},
            {"name": "二七纪念塔", "type": "地标", "rating": 4.3, "price": 0, "hours": 1, "slot": "evening", "desc": "郑州城市地标", "story": "为纪念1923年京汉铁路工人大罢工而建，双塔并联独具特色。"},
            {"name": "黄帝故里", "type": "文化", "rating": 4.4, "price": 0, "hours": 2, "slot": "afternoon", "desc": "拜祖大典举办地", "story": "新郑黄帝故里每年举办拜祖大典，海内外华人寻根之地。"},
        ],
        "culture": {
            "history": "郑州是商代都城与黄帝故里，中原文化核心城市，也是中国铁路枢纽。",
            "stories": ["商城遗址夯土城墙历经3600年仍有遗存。", "少林寺塔林保存历代高僧墓塔200余座。"],
            "customs": "农历三月三新郑拜祖；二月二龙抬头吃龙须面。",
            "figures": ["黄帝", "杜甫", "白居易", "列子"],
        },
        "hotels": {
            "budget": {"name": "二七广场经济酒店", "price": 190, "desc": "市中心，交通便利", "area": "二七", "stars": 3, "room_type": "标准间"},
            "comfort": {"name": "郑东新区四星酒店", "price": 380, "desc": "新区CBD，设施新", "area": "郑东新区", "stars": 4, "room_type": "商务双床"},
            "luxury": {"name": "美盛喜来登/建业艾美", "price": 900, "desc": "高端商务接待", "area": "郑东新区", "stars": 5, "room_type": "行政客房"},
        },
    },
    "沈阳": {
        "tagline": "一朝发祥地 · 两代帝王都",
        "description": "清前史迹与东北烟火气并存，故宫、帅府与烧烤夜市同样精彩。",
        "highlights": ["沈阳故宫", "张氏帅府", "北陵公园", "中街", "九一八历史博物馆"],
        "food": [
            {"name": "老边饺子", "desc": "煸馅工艺，皮薄馅大"},
            {"name": "李连贵熏肉大饼", "desc": "熏香酥脆，老字号"},
            {"name": "鸡架", "desc": "沈阳烧烤灵魂"},
            {"name": "白肉血肠", "desc": "满族传统菜"},
        ],
        "attractions": [
            {"name": "沈阳故宫", "type": "古迹", "rating": 4.7, "price": 50, "hours": 3, "slot": "morning", "desc": "清初皇宫，努尔哈赤与皇太极", "story": "沈阳故宫是仅次于北京故宫的皇家宫殿群，大政殿与十王亭别具特色。"},
            {"name": "张氏帅府", "type": "古迹", "rating": 4.5, "price": 50, "hours": 2, "slot": "afternoon", "desc": "张作霖、张学良故居", "story": "大青楼与小青楼见证了东北易帜与民国风云。"},
            {"name": "北陵公园", "type": "自然", "rating": 4.4, "price": 30, "hours": 2.5, "slot": "afternoon", "desc": "清昭陵，皇太极陵墓", "story": "昭陵是清‘关外三陵’中规模最大的一座，松柏苍郁。"},
            {"name": "中街", "type": "街区", "rating": 4.3, "price": 0, "hours": 2, "slot": "evening", "desc": "中国最早的商业街之一", "story": "中街始建于明末清初，至今仍是沈阳最热闹的商圈。"},
        ],
        "culture": {
            "history": "沈阳是清朝发祥地，1625年努尔哈赤迁都于此，近代成为重工业基地。",
            "stories": ["皇太极在沈阳建立大清国号。", "九一八事变在沈阳爆发，历史博物馆警钟长鸣。"],
            "customs": "冬至吃酸菜白肉；正月里逛庙会、看秧歌。",
            "figures": ["努尔哈赤", "皇太极", "张学良", "赵一荻"],
        },
        "hotels": {
            "budget": {"name": "中街经济酒店", "price": 200, "desc": "商圈核心，美食多", "area": "中街", "stars": 3, "room_type": "标准大床"},
            "comfort": {"name": "太原街/市府广场四星", "price": 400, "desc": "出行便利", "area": "和平区", "stars": 4, "room_type": "商务双床"},
            "luxury": {"name": "君悦/香格里拉沈阳", "price": 1000, "desc": "高端接待标准", "area": "金廊", "stars": 5, "room_type": "豪华客房"},
        },
    },
    "福州": {
        "tagline": "有福之州 · 三山两塔",
        "description": "闽都文化与温泉之城，三坊七巷保存明清坊巷格局。",
        "highlights": ["三坊七巷", "鼓山", "西湖公园", "林则徐纪念馆", "上下杭"],
        "food": [
            {"name": "佛跳墙", "desc": "闽菜之首，坛启荤香"},
            {"name": "肉燕", "desc": "燕皮薄如纸，福州一绝"},
            {"name": "鱼丸", "desc": "包心鱼丸，弹牙鲜香"},
            {"name": "锅边糊", "desc": "福州早餐经典"},
        ],
        "attractions": [
            {"name": "三坊七巷", "type": "街区", "rating": 4.7, "price": 0, "hours": 3, "slot": "morning", "desc": "中国城市里坊制度活化石", "story": "三坊七巷走出林则徐、严复、林觉民等众多影响中国历史的人物。"},
            {"name": "鼓山", "type": "自然", "rating": 4.5, "price": 0, "hours": 3.5, "slot": "afternoon", "desc": "涌泉寺与摩崖石刻", "story": "鼓山摩崖石刻保存历代名家题刻，涌泉寺为闽刹之冠。"},
            {"name": "西湖公园", "type": "自然", "rating": 4.3, "price": 0, "hours": 2, "slot": "afternoon", "desc": "闽都古典园林", "story": "福州西湖始建于晋代，辛弃疾曾赞其不输杭州西湖。"},
            {"name": "上下杭", "type": "街区", "rating": 4.4, "price": 0, "hours": 2, "slot": "evening", "desc": "闽商文化历史街区", "story": "上下杭是近代福州商业中心，会馆与老洋行林立。"},
        ],
        "culture": {
            "history": "福州有2200多年建城史，是船政文化发源地与著名侨乡。",
            "stories": ["林则徐‘苟利国家生死以’出自福州。", "船政学堂培养了近代中国第一批海军人才。"],
            "customs": "拗九节送拗九粥；中秋摆塔、摆厝。",
            "figures": ["林则徐", "严复", "林觉民", "冰心"],
        },
        "hotels": {
            "budget": {"name": "三坊七巷经济酒店", "price": 230, "desc": "老城核心，步行游览", "area": "鼓楼", "stars": 3, "room_type": "标准间"},
            "comfort": {"name": "五四路/温泉公园四星", "price": 450, "desc": "可泡温泉", "area": "鼓楼", "stars": 4, "room_type": "温泉双床"},
            "luxury": {"name": "三迪希尔顿/香格里拉", "price": 1200, "desc": "高端温泉度假", "area": "台江/鼓楼", "stars": 5, "room_type": "行政套房"},
        },
    },
    "济南": {
        "tagline": "泉城 · 家家泉水户户垂杨",
        "description": "趵突泉、大明湖与千佛山构成泉城骨架，老城巷子里尽是泉声。",
        "highlights": ["趵突泉", "大明湖", "千佛山", "芙蓉街", "曲水亭街"],
        "food": [
            {"name": "把子肉", "desc": "酱香浓郁，济南硬菜"},
            {"name": "甜沫", "desc": "咸口小米粥，早餐标配"},
            {"name": "油旋", "desc": "外酥里嫩，葱香四溢"},
            {"name": "黄河鲤鱼", "desc": "糖醋或红烧皆宜"},
        ],
        "attractions": [
            {"name": "趵突泉", "type": "自然", "rating": 4.7, "price": 40, "hours": 2, "slot": "morning", "desc": "天下第一泉", "story": "趵突泉三窟并发，昼夜喷涌，乾隆御封‘天下第一泉’。"},
            {"name": "大明湖", "type": "自然", "rating": 4.6, "price": 0, "hours": 2.5, "slot": "afternoon", "desc": "湖光山色，历下亭著名", "story": "‘四面荷花三面柳，一城山色半城湖’写的就是大明湖。"},
            {"name": "千佛山", "type": "自然", "rating": 4.4, "price": 30, "hours": 3, "slot": "afternoon", "desc": "俯瞰泉城全景", "story": "隋代佛教造像遍布山间，与趵突泉、大明湖并称济南三大名胜。"},
            {"name": "曲水亭街", "type": "街区", "rating": 4.5, "price": 0, "hours": 1.5, "slot": "evening", "desc": "泉水人家慢生活", "story": "曲水亭街泉水穿街过巷，是老济南‘家家泉水’的活标本。"},
        ],
        "culture": {
            "history": "济南因泉而生，龙山文化发源区域，自古为齐鲁文化重镇。",
            "stories": ["李清照‘知否知否，应是绿肥红瘦’写于济南。", "老舍笔下《济南的冬天》让泉城温暖入心。"],
            "customs": "元宵节花灯会；泉水节泡茶品泉。",
            "figures": ["李清照", "辛弃疾", "扁鹊", "房玄龄"],
        },
        "hotels": {
            "budget": {"name": "泉城路经济酒店", "price": 200, "desc": "近趵突泉与芙蓉街", "area": "泉城路", "stars": 3, "room_type": "标准间"},
            "comfort": {"name": "大明湖/千佛山四星", "price": 400, "desc": "景区附近", "area": "历下区", "stars": 4, "room_type": "城景双床"},
            "luxury": {"name": "香格里拉/舜和", "price": 1000, "desc": "泉城高端接待", "area": "泺源大街", "stars": 5, "room_type": "豪华客房"},
        },
    },
    "贵阳": {
        "tagline": "避暑之爽 · 山地公园省",
        "description": "夏季凉爽，酸汤美食与喀斯特山水兼得，青岩古镇与黔灵山近在城中。",
        "highlights": ["青岩古镇", "黔灵山公园", "甲秀楼", "花溪公园", "天河潭"],
        "food": [
            {"name": "酸汤鱼", "desc": "苗家酸汤，鲜辣开胃"},
            {"name": "肠旺面", "desc": "贵阳早餐标志"},
            {"name": "丝娃娃", "desc": "小吃裹菜，清爽有趣"},
            {"name": "豆腐圆子", "desc": "外脆里嫩，蘸辣椒水"},
        ],
        "attractions": [
            {"name": "青岩古镇", "type": "古镇", "rating": 4.5, "price": 60, "hours": 3, "slot": "morning", "desc": "600年军事古镇", "story": "青岩古镇出过云贵首位状元赵以炯，石板路与城门保存完好。"},
            {"name": "黔灵山公园", "type": "自然", "rating": 4.6, "price": 5, "hours": 3, "slot": "afternoon", "desc": "城市中的野生猕猴乐园", "story": "弘福寺香火旺盛，山间猕猴不怕人，是市民后花园。"},
            {"name": "甲秀楼", "type": "古迹", "rating": 4.4, "price": 0, "hours": 1.5, "slot": "evening", "desc": "南明河上地标夜景", "story": "甲秀楼始建于明万历年间，取‘科甲挺秀’之意，夜景最佳。"},
            {"name": "花溪公园", "type": "自然", "rating": 4.3, "price": 0, "hours": 2.5, "slot": "afternoon", "desc": "山水田园，骑行胜地", "story": "花溪被誉为‘高原明珠’，巴金在此写下浪漫篇章。"},
        ],
        "culture": {
            "history": "贵阳因位于贵山之南而得名，是多民族聚居的西南中心城市。",
            "stories": ["青岩古镇是茶马古道上的重要驿站。", "苗族芦笙节与侗族大歌展示多彩民族风情。"],
            "customs": "四月八苗族歌节；酸食文化深入日常。",
            "figures": ["王阳明", "赵以炯", "任可澄"],
        },
        "hotels": {
            "budget": {"name": "甲秀楼经济酒店", "price": 180, "desc": "市中心，夜景方便", "area": "南明区", "stars": 3, "room_type": "标准间"},
            "comfort": {"name": "花溪/观山湖四星", "price": 380, "desc": "环境清幽", "area": "观山湖", "stars": 4, "room_type": "高级双床"},
            "luxury": {"name": "凯悦/亨特索菲特", "price": 900, "desc": "避暑高端之选", "area": "观山湖", "stars": 5, "room_type": "行政客房"},
        },
    },
    "合肥": {
        "tagline": "三国故地 · 包拯家乡",
        "description": "江淮文化重镇，逍遥津、包公园讲述三国与包公故事。",
        "highlights": ["包公园", "逍遥津公园", "安徽省博物院", "三河古镇", "李鸿章故居"],
        "food": [
            {"name": "三河米饺", "desc": "外酥里糯，古镇名点"},
            {"name": "李鸿章大杂烩", "desc": "皖菜经典"},
            {"name": "吴山贡鹅", "desc": "咸香入味"},
            {"name": "下塘烧饼", "desc": "酥脆层多"},
        ],
        "attractions": [
            {"name": "包公园", "type": "文化", "rating": 4.5, "price": 0, "hours": 2.5, "slot": "morning", "desc": "包拯故里纪念园", "story": "包公园含包公祠、清风阁，纪念‘清心为治本’的包青天。"},
            {"name": "逍遥津公园", "type": "自然", "rating": 4.3, "price": 0, "hours": 2, "slot": "afternoon", "desc": "三国古战场遗址", "story": "张辽威震逍遥津，以少胜多击败孙权，留下千古佳话。"},
            {"name": "安徽省博物院", "type": "博物馆", "rating": 4.6, "price": 0, "hours": 2.5, "slot": "afternoon", "desc": "楚文化与徽州文化", "story": "院藏楚大鼎、徽州三雕，完整呈现江淮文明脉络。"},
            {"name": "三河古镇", "type": "古镇", "rating": 4.4, "price": 0, "hours": 3, "slot": "morning", "desc": "水乡古镇，太平天国战场", "story": "三河因丰乐河、杭埠河、小南河交汇而得名，米饺与夜景有名。"},
        ],
        "culture": {
            "history": "合肥古称庐州，三国故地，包拯、李鸿章皆出于此。",
            "stories": ["逍遥津之战让张辽名震江东。", "包拯‘不持一砚归’传为佳话。"],
            "customs": "冬至喝老母鸡汤；端午赛龙舟。",
            "figures": ["包拯", "李鸿章", "刘铭传", "杨振宁"],
        },
        "hotels": {
            "budget": {"name": "淮河路经济酒店", "price": 190, "desc": "步行街商圈", "area": "庐阳", "stars": 3, "room_type": "标准间"},
            "comfort": {"name": "天鹅湖/政务区四星", "price": 400, "desc": "新区环境好", "area": "政务区", "stars": 4, "room_type": "城景双床"},
            "luxury": {"name": "合肥君悦/希尔顿", "price": 900, "desc": "高端商务", "area": "政务区", "stars": 5, "room_type": "行政客房"},
        },
    },
    "海口": {
        "tagline": "椰城 · 骑楼与火山",
        "description": "热带滨海省会，骑楼老街的南洋风情与火山地质奇观并存。",
        "highlights": ["骑楼老街", "火山口公园", "假日海滩", "五公祠", "万绿园"],
        "food": [
            {"name": "海南鸡饭", "desc": "文昌鸡配鸡油饭"},
            {"name": "清补凉", "desc": "椰奶清补凉消暑神器"},
            {"name": "老爸茶", "desc": "海口慢生活标配"},
            {"name": "椰子鸡火锅", "desc": "清甜椰汤涮鸡"},
            {"name": "辣汤饭", "desc": "本地早餐，胡椒暖胃"},
        ],
        "attractions": [
            {"name": "骑楼老街", "type": "街区", "rating": 4.6, "price": 0, "hours": 2.5, "slot": "morning", "desc": "南洋风格百年骑楼", "story": "骑楼是归侨从南洋带回的建筑样式，适应热带多雨气候。"},
            {"name": "雷琼海口火山群世界地质公园", "type": "自然", "rating": 4.5, "price": 60, "hours": 3, "slot": "afternoon", "desc": "万年火山口与熔岩隧道", "story": "马鞍岭火山口是海口保存最完好的死火山口之一。"},
            {"name": "假日海滩", "type": "自然", "rating": 4.3, "price": 0, "hours": 2.5, "slot": "afternoon", "desc": "市区免费海滩", "story": "假日海滩是海口人看日落、喝椰子的首选地。"},
            {"name": "五公祠", "type": "古迹", "rating": 4.2, "price": 20, "hours": 1.5, "slot": "afternoon", "desc": "海南第一楼，纪念五公", "story": "五公祠纪念李德裕等五位贬琼名臣，是海南人文地标。"},
        ],
        "culture": {
            "history": "海口自宋代开埠，骑楼见证华侨下南洋的历史，也是琼剧发源传播地。",
            "stories": ["苏东坡贬儋州途经海口，留下诗文与教化。", "骑楼老街的商号招牌仍可读出南洋往事。"],
            "customs": "军坡节装军巡游；公期宴请亲朋。",
            "figures": ["苏东坡", "海瑞", "丘濬"],
        },
        "hotels": {
            "budget": {"name": "骑楼老街经济酒店", "price": 220, "desc": "老城核心，美食多", "area": "龙华", "stars": 3, "room_type": "标准间"},
            "comfort": {"name": "假日海滩/西海岸四星", "price": 480, "desc": "海景房", "area": "西海岸", "stars": 4, "room_type": "海景双床"},
            "luxury": {"name": "香格里拉/丽思卡尔顿海口", "price": 1400, "desc": "滨海度假奢华", "area": "西海岸", "stars": 5, "room_type": "海景套房"},
        },
    },
}

# 参考项目 corpus 中的热门景点补充（增强已有城市）
CORPUS_ATTRACTIONS: dict[str, list[dict[str, Any]]] = {
    "北京": [
        {"name": "天安门广场", "type": "地标", "rating": 4.7, "price": 0, "hours": 1.5, "slot": "morning", "desc": "世界最大城市广场之一", "story": "升旗仪式随日出进行，是北京仪式感最强的清晨。", "source": "北京旅游官方攻略"},
        {"name": "北京环球度假区", "type": "主题", "rating": 4.7, "price": 528, "hours": 8, "slot": "morning", "desc": "环球影城主题乐园", "story": "哈利·波特与变形金刚园区人气最高，建议开园即入。", "source": "北京文旅"},
    ],
    "成都": [
        {"name": "成都大熊猫繁育研究基地", "type": "自然", "rating": 4.8, "price": 55, "hours": 3.5, "slot": "morning", "desc": "上午熊猫更活跃", "story": "建议8点前入园，月亮产房与幼年园区最热门。", "source": "成都文旅攻略"},
        {"name": "都江堰", "type": "古迹", "rating": 4.8, "price": 80, "hours": 4, "slot": "morning", "desc": "两千余年仍在服役的水利工程", "story": "李冰父子筑堰，使成都平原成为天府之国。", "source": "成都文旅攻略"},
    ],
    "上海": [
        {"name": "外滩", "type": "地标", "rating": 4.8, "price": 0, "hours": 2, "slot": "evening", "desc": "万国建筑博览与陆家嘴夜景", "story": "外滩建筑群见证上海开埠百年，对岸是现代中国天际线。", "source": "上海城市漫游指南"},
        {"name": "上海迪士尼乐园", "type": "主题", "rating": 4.7, "price": 475, "hours": 8, "slot": "morning", "desc": "中国大陆首座迪士尼", "story": "建议单独安排一整天，烟花秀是压轴。", "source": "上海文旅"},
    ],
}

DEFAULT_HOTELS_TEMPLATE = {
    "budget": {"name": "市中心经济型酒店", "price": 240, "desc": "性价比之选，交通便利", "area": "市中心", "stars": 3, "room_type": "标准间"},
    "comfort": {"name": "市区舒适型酒店", "price": 480, "desc": "位置方便，设施齐全", "area": "市中心", "stars": 4, "room_type": "高级双床"},
    "luxury": {"name": "城市地标豪华酒店", "price": 1500, "desc": "高品质服务与景观", "area": "核心商圈", "stars": 5, "room_type": "豪华客房"},
}


def build_docs() -> list[dict]:
    """兼容参考项目的语料文档结构，便于检索/导入。"""
    docs: list[dict] = []
    for city_name, packs in CORPUS_ATTRACTIONS.items():
        for item in packs:
            docs.append(
                {
                    "id": item["name"],
                    "name": item["name"],
                    "city": city_name,
                    "category": "attraction",
                    "content": f"{item['name']} {item.get('desc','')} {item.get('story','')}",
                    "source": item.get("source", "内置语料"),
                    "fee": item.get("price", 0),
                    "note": item.get("story", ""),
                    "tags": [item.get("type", "attraction")],
                }
            )
    for city_name, tiers in HOTELS_CATALOG.items():
        for tier, hotel in tiers.items():
            docs.append(
                {
                    "id": f"{city_name}-{tier}-{hotel['name']}",
                    "name": hotel["name"],
                    "city": city_name,
                    "category": "hotel",
                    "content": f"{hotel['name']} {hotel.get('desc','')} {hotel.get('area','')} {hotel.get('stars')}星",
                    "source": "内置酒店目录",
                    "fee": hotel.get("price", 0),
                    "note": hotel.get("desc", ""),
                    "tags": [tier, hotel.get("room_type", "")],
                    "tier": tier,
                }
            )
    for city_name, enrich in SKELETON_ENRICHMENT.items():
        for item in enrich.get("attractions") or []:
            docs.append(
                {
                    "id": item["name"],
                    "name": item["name"],
                    "city": city_name,
                    "category": "attraction",
                    "content": f"{item['name']} {item.get('desc','')} {item.get('story','')}",
                    "source": "骨架城市增强包",
                    "fee": item.get("price", 0),
                    "note": item.get("story", ""),
                    "tags": [item.get("type", "attraction")],
                }
            )
        for food in enrich.get("food") or []:
            docs.append(
                {
                    "id": f"{city_name}-{food['name']}",
                    "name": food["name"],
                    "city": city_name,
                    "category": "food",
                    "content": f"{food['name']} {food.get('desc','')}",
                    "source": "骨架城市增强包",
                    "fee": 40,
                    "note": food.get("desc", ""),
                    "tags": ["美食"],
                }
            )
    return docs
