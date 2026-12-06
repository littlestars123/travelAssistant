"""Itinerary planner: day timeline + hotels + budget."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from app.data.cities import resolve_city
from app.tools.geo import fmt_money

WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]

ACTIVITY_POOL = [
    {"name": "城市漫步 · 老街巷", "emoji": "🚶", "detail": "深入老城街巷，感受当地人的日常烟火气", "cost": 0},
    {"name": "本地美食探店", "emoji": "🍢", "detail": "跟着高分榜打卡当地人气小吃", "cost": 80},
    {"name": "夜市/夜景观赏", "emoji": "🌃", "detail": "入夜后去最热闹的街区看城市夜景", "cost": 0},
    {"name": "咖啡馆/茶馆小憩", "emoji": "☕", "detail": "找一家本地特色咖啡馆慢下来", "cost": 45},
    {"name": "书店/文创店打卡", "emoji": "📚", "detail": "逛逛城市书店与文创集市", "cost": 60},
    {"name": "公园晨练/散步", "emoji": "🌳", "detail": "清晨去城市公园散步", "cost": 0},
    {"name": "博物馆/美术馆观展", "emoji": "🖼️", "detail": "看看近期展览，加点文化浓度", "cost": 40},
    {"name": "购物街区买买买", "emoji": "🛍️", "detail": "淘点地方特产与手信", "cost": 150},
    {"name": "夜景灯光秀", "emoji": "✨", "detail": "登高或临水看华灯初上", "cost": 30},
    {"name": "本地菜市场巡礼", "emoji": "🥬", "detail": "钻进本地菜市场感受烟火气", "cost": 30},
]

TRANSPORT_TIPS = [
    "🚇 景点间建议地铁出行，约20-30分钟",
    "🚶 两个景点相距不远，步行15分钟可达",
    "🚕 打车或网约车约15分钟，注意预留时间",
    "🚌 公交直达，沿途还能看看城市街景",
    "🚲 共享单车骑行，低碳又自由",
]

MEAL_COST = {"budget": 60, "comfort": 100, "luxury": 180}
LOCAL_TRANSPORT_DAY = {"budget": 20, "comfort": 35, "luxury": 60}


def _parse_date(value: str | datetime | date | None) -> date:
    if value is None or value == "":
        return date.today()
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    s = str(value).strip()
    for fmt in ("%Y-%m-%d", "%Y/%m/%d"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return date.today()


def build_itinerary(
    city_key: str,
    start_date: str | date | None,
    days: int = 3,
    budget_tier: str = "comfort",
) -> dict[str, Any]:
    city = resolve_city(city_key)
    if not city:
        raise ValueError(f"未找到城市「{city_key}」")
    days = max(1, min(5, int(days or 3)))
    if budget_tier not in ("budget", "comfort", "luxury"):
        budget_tier = "comfort"
    start = _parse_date(start_date)

    attractions = list(city.get("attractions") or [])
    slot_order = {"morning": 0, "afternoon": 1, "evening": 2, "night": 3, "flex": 4}
    attractions.sort(key=lambda a: (slot_order.get(a.get("slot"), 4), -float(a.get("rating") or 0)))

    foods = list(city.get("food") or [])
    hotels = city.get("hotels") or {}
    hotel = hotels.get(budget_tier) or hotels.get("comfort") or {
        "name": "市区酒店",
        "price": 400,
        "desc": "位置方便",
    }

    act_i = 0
    pool_i = 0
    food_i = 0
    used_attr: set[str] = set()
    theme_names = ["经典地标日", "文化深度日", "自然休闲日", "市井烟火日", "慢旅行日"]

    def pick_attr():
        nonlocal act_i
        while act_i < len(attractions):
            a = attractions[act_i]
            act_i += 1
            if a.get("name") not in used_attr:
                used_attr.add(a.get("name"))
                return a
        return None

    def pick_pool():
        nonlocal pool_i
        item = ACTIVITY_POOL[pool_i % len(ACTIVITY_POOL)]
        pool_i += 1
        return item

    def pick_food():
        nonlocal food_i
        if not foods:
            return {"name": "当地特色美食", "desc": "可按预算自行选择本地餐厅"}
        f = foods[food_i % len(foods)]
        food_i += 1
        return f

    daily = []
    total_cost = 0
    nights = max(0, days - 1)

    for d in range(days):
        dt = start + timedelta(days=d)
        weekday = WEEKDAYS[dt.weekday()]
        date_text = f"{dt.month}月{dt.day}日 {weekday}"

        morning = pick_attr()
        afternoon = pick_attr()
        evening = pick_attr() or pick_pool()

        entries = []
        day_cost = 0

        def add_entry(time_label: str, title: str, detail: str, emoji: str, cost: float, extra: dict | None = None):
            nonlocal day_cost
            entry = {
                "time": time_label,
                "title": title,
                "detail": detail,
                "emoji": emoji,
                "cost": cost,
                "costText": fmt_money(cost),
            }
            if extra:
                entry.update(extra)
            entries.append(entry)
            day_cost += cost

        if morning:
            fee = float(morning.get("price") or 0)
            add_entry(
                "09:00",
                morning.get("name", "上午游览"),
                morning.get("desc") or morning.get("story", "")[:60] or "上午游览",
                "📍",
                fee,
                {
                    "type": "attraction",
                    "slot": "morning",
                    "rating": morning.get("rating"),
                    "hours": morning.get("hours"),
                    "story": morning.get("story", ""),
                },
            )
        else:
            pool = pick_pool()
            add_entry("09:00", pool["name"], pool["detail"], pool["emoji"], pool["cost"], {"type": "activity"})

        lunch = pick_food()
        add_entry(
            "12:00",
            f"午餐 · {lunch.get('name')}",
            lunch.get("desc", ""),
            "🍜",
            float(MEAL_COST[budget_tier]),
            {"type": "food"},
        )

        if afternoon:
            fee = float(afternoon.get("price") or 0)
            add_entry(
                "14:00",
                afternoon.get("name", "下午游览"),
                afternoon.get("desc") or "下午继续游览",
                "📍",
                fee,
                {
                    "type": "attraction",
                    "slot": "afternoon",
                    "rating": afternoon.get("rating"),
                    "hours": afternoon.get("hours"),
                    "story": afternoon.get("story", ""),
                },
            )
        else:
            pool = pick_pool()
            add_entry("14:00", pool["name"], pool["detail"], pool["emoji"], pool["cost"], {"type": "activity"})

        dinner = pick_food()
        add_entry(
            "18:00",
            f"晚餐 · {dinner.get('name')}",
            dinner.get("desc", ""),
            "🍽️",
            float(MEAL_COST[budget_tier]),
            {"type": "food"},
        )

        # evening
        ev_title = evening.get("name") if isinstance(evening, dict) and evening.get("price") is not None and "slot" in evening else None
        if ev_title:
            fee = float(evening.get("price") or 0)
            add_entry(
                "19:30",
                evening.get("name"),
                evening.get("desc") or "夜间活动",
                "🌙",
                fee,
                {
                    "type": "attraction",
                    "slot": "evening",
                    "rating": evening.get("rating"),
                    "story": evening.get("story", ""),
                },
            )
        else:
            pool = evening if isinstance(evening, dict) and "emoji" in evening else pick_pool()
            add_entry("19:30", pool.get("name", "夜游"), pool.get("detail", ""), pool.get("emoji", "🌙"), pool.get("cost", 0), {"type": "activity"})

        local_transport = float(LOCAL_TRANSPORT_DAY[budget_tier])
        day_cost += local_transport
        tip = TRANSPORT_TIPS[d % len(TRANSPORT_TIPS)]
        total_cost += day_cost

        daily.append(
            {
                "day": d + 1,
                "date": dt.isoformat(),
                "dateText": date_text,
                "theme": theme_names[d % len(theme_names)],
                "entries": entries,
                "transportTip": tip,
                "dayCost": int(day_cost),
                "dayCostText": fmt_money(day_cost),
            }
        )

    hotel_cost = int(float(hotel.get("price") or 400)) * nights
    tickets_food_transport = int(total_cost)
    grand = hotel_cost + tickets_food_transport
    within = budget_tier != "budget" or grand <= 2500 * max(1, days)

    overview = (
        f"{city.get('name')} · {days}日行程（{budget_tier}档）："
        f"酒店 {hotel.get('name')}（{fmt_money(hotel.get('price'))}/晚 × {nights}晚），"
        f"预算合计约 {fmt_money(grand)}"
    )

    # full hotel catalog from imported data
    all_hotels = city.get("hotels") or {}
    hotel_options = []
    for tier, label in (("budget", "经济"), ("comfort", "舒适"), ("luxury", "豪华")):
        h = all_hotels.get(tier) or {}
        try:
            p = float(h.get("price") or 0)
        except Exception:
            p = 0
        hotel_options.append(
            {
                "tier": tier,
                "tierLabel": label,
                "name": h.get("name"),
                "price": h.get("price"),
                "desc": h.get("desc", ""),
                "area": h.get("area", ""),
                "stars": h.get("stars"),
                "room_type": h.get("room_type", ""),
                "nights": nights,
                "total_estimated": int(p * nights),
            }
        )

    return {
        "city": city.get("name"),
        "cityId": city.get("id"),
        "startDate": start.isoformat(),
        "days": days,
        "budgetTier": budget_tier,
        "overview": overview,
        "hotels": {
            "name": hotel.get("name"),
            "price": hotel.get("price"),
            "desc": hotel.get("desc", ""),
            "nights": nights,
            "total": hotel_cost,
            "area": hotel.get("area", ""),
            "stars": hotel.get("stars"),
            "room_type": hotel.get("room_type", "标准间"),
        },
        "hotel_options": hotel_options,
        "daily": daily,
        "budget": {
            "hotel": hotel_cost,
            "tickets_food_transport": tickets_food_transport,
            "total": grand,
            "totalText": fmt_money(grand),
            "within_budget": within,
            "tier": budget_tier,
        },
        "highlights": (city.get("highlights") or [])[:6],
    }
