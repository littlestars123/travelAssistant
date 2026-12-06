"""Weather + outfit advice based on monthly climate stats."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from app.data.cities import resolve_city
from app.tools.geo import fmt_money

WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]

OUTFIT_BANDS = [
    {
        "range": (-99, -10),
        "label": "极寒",
        "emoji": "🥶",
        "summary": "冰天雪地，务必全副武装",
        "outfits": ["🧥 长款加厚羽绒服", "🧶 保暖内衣+羊毛衫", "🧣 围巾帽子手套", "🥾 防滑雪地靴"],
        "tip": "随身携带暖宝宝，手机注意保暖",
    },
    {
        "range": (-10, 0),
        "label": "严寒",
        "emoji": "🧊",
        "summary": "天寒地冻，注意保暖",
        "outfits": ["🧥 厚羽绒服/加厚呢大衣", "🧶 毛衣+保暖内衣", "🧣 围巾手套", "🥾 保暖防滑鞋"],
        "tip": "室内外温差大，注意增减衣物",
    },
    {
        "range": (0, 10),
        "label": "冷",
        "emoji": "🌬️",
        "summary": "气温较低，厚外套是刚需",
        "outfits": ["🧥 呢大衣/轻薄羽绒服", "👕 毛衣+打底衫", "👖 牛仔裤/休闲裤", "👟 舒适运动鞋"],
        "tip": "早晚温差明显，建议洋葱式叠穿",
    },
    {
        "range": (10, 18),
        "label": "微凉",
        "emoji": "🍂",
        "summary": "体感舒适偏凉，薄外套正好",
        "outfits": ["🧥 风衣/牛仔外套", "👕 长袖T恤或卫衣", "👖 休闲裤", "👟 运动鞋"],
        "tip": "早晚加一件薄外套",
    },
    {
        "range": (18, 26),
        "label": "舒适",
        "emoji": "😎",
        "summary": "体感舒适，出行黄金天气",
        "outfits": ["👕 短袖/长袖T恤", "👖 休闲裤/裙装", "🧥 薄外套或防晒衣", "👟 轻便运动鞋"],
        "tip": "防晒与补水别忘",
    },
    {
        "range": (26, 32),
        "label": "热",
        "emoji": "🔥",
        "summary": "天气炎热，注意防暑",
        "outfits": ["👕 透气短袖", "🩳 短裤/轻薄裙装", "🕶️ 墨镜防晒帽", "👟 透气凉鞋/运动鞋"],
        "tip": "避开正午暴晒，多补水",
    },
    {
        "range": (32, 99),
        "label": "炎热",
        "emoji": "🥵",
        "summary": "高温高热，防晒防暑是重点",
        "outfits": ["👕 高透气速干衣", "🧴 高倍防晒霜", "🧢 遮阳帽墨镜", "💧 随身水杯"],
        "tip": "尽量安排室内或早晚活动",
    },
]


def _parse_date(value: str | date | datetime | None) -> date:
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


def _band_for(temp: float) -> dict[str, Any]:
    for b in OUTFIT_BANDS:
        lo, hi = b["range"]
        if lo <= temp < hi:
            return b
    return OUTFIT_BANDS[4]


def _climate_at(climate: dict[str, Any], month: int) -> tuple[float, float, float]:
    hi = climate.get("hi") or [20] * 12
    lo = climate.get("lo") or [10] * 12
    rain = climate.get("rain") or [5] * 12
    idx = (month - 1) % 12
    return float(hi[idx]), float(lo[idx]), float(rain[idx])


def build_weather(city_key: str, start_date: str | date | None, days: int = 3) -> dict[str, Any]:
    city = resolve_city(city_key)
    if not city:
        raise ValueError(f"未找到城市「{city_key}」")
    days = max(1, min(5, int(days or 3)))
    start = _parse_date(start_date)
    climate = city.get("climate") or {}

    months = []
    temp_sum = 0
    rain_sum = 0
    for d in range(days):
        dt = start + timedelta(days=d)
        hi, lo, rain = _climate_at(climate, dt.month)
        avg = (hi + lo) / 2
        temp_sum += avg
        rain_sum += rain / 30  # rough daily share
        months.append(
            {
                "date": dt.isoformat(),
                "dateText": f"{dt.month}月{dt.day}日 {WEEKDAYS[dt.weekday()]}",
                "hi": hi,
                "lo": lo,
                "rain": round(rain / 30, 1),
                "avg": round(avg, 1),
            }
        )

    avg_temp = temp_sum / days
    band = _band_for(avg_temp)
    gear = []
    if rain_sum / days >= 0.8 or any(m["rain"] >= 0.8 for m in months):
        gear.append({"emoji": "☔", "item": "折叠伞/雨衣", "why": "行程期间降水概率较高"})
    if avg_temp >= 26:
        gear.append({"emoji": "🧴", "item": "防晒霜+遮阳帽", "why": "紫外线强，注意防晒"})
    if avg_temp < 10:
        gear.append({"emoji": "🧣", "item": "保暖配件", "why": "气温偏低，注意防风保暖"})
    if city.get("id") == "lhasa" or "拉萨" in str(city.get("name")):
        gear.append({"emoji": "💊", "item": "抗高反常备药", "why": "高原地区注意高反"})
    if any(k in (climate.get("note") or "") for k in ("海", "三亚", "青岛", "厦门", "大连")) or city.get("id") in (
        "sanya",
        "qingdao",
        "xiamen",
        "dalian",
        "hongkong",
        "haikou",
        "shenzhen",
    ):
        gear.append({"emoji": "👙", "item": "泳衣/速干衣", "why": "滨海/亲水目的地"})
    if not gear:
        gear.append({"emoji": "🎒", "item": "轻便双肩包", "why": "日常出行装载水与随身物"})

    period = f"{start.month}月{start.day}日起 {days}天"
    summary = (
        f"{city.get('name')} {period} 气温约 {avg_temp:.0f}°C（{band['emoji']}{band['label']}），"
        f"依据月度气候统计推算"
    )
    if climate.get("note"):
        summary += f"。{climate['note']}"

    return {
        "cityName": city.get("name"),
        "cityId": city.get("id"),
        "period": period,
        "months": months,
        "summary": summary,
        "avgTemp": round(avg_temp, 1),
        "band": {
            "label": band["label"],
            "emoji": band["emoji"],
            "summary": band["summary"],
            "outfits": band["outfits"],
            "tip": band["tip"],
        },
        "gear": gear,
        "source": "monthly_climate_stats",
        "disclaimer": "天气基于城市月度气候统计估算，出行前请以实时预报为准",
    }
