"""Natural language parsing for travel requests (rule engine)."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any

from app.data.cities import match_city, resolve_city

_ADJ_KEYWORDS = (
    "改到", "换成", "变成", "调整", "增加", "减少", "去掉", "删除", "不要", "不去",
    "预算", "消费", "日期", "推迟", "提前", "天数", "交通", "美食", "景点", "酒店",
)


def _pad2(n: int) -> str:
    return f"{n:02d}"


def parse_date_raw(text: str, today: date | None = None) -> tuple[date | None, str]:
    today = today or date.today()
    t = text or ""

    if "大后天" in t:
        return today + timedelta(days=3), ""
    if "后天" in t:
        return today + timedelta(days=2), ""
    if "明天" in t or "明日" in t:
        return today + timedelta(days=1), ""
    if "今天" in t or "今日" in t:
        return today, ""

    if re.search(r"下(?:个)?(周末|周|星期)", t):
        d = today + timedelta(days=7)
        return d, "按下周估算"

    festivals = [
        ("元旦", 1, 1),
        ("春节", 2, 10),
        ("五一", 5, 1),
        ("端午", 6, 10),
        ("中秋", 9, 15),
        ("国庆", 10, 1),
    ]
    for name, month, day in festivals:
        if name in t:
            y = today.year
            d = date(y, month, day)
            if d < today:
                d = date(y + 1, month, day)
            return d, f"{name}按公历{d.year}-{_pad2(month)}-{_pad2(day)}近似估算"

    m = re.search(r"(20\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})", t)
    if m:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3))), ""

    m = re.search(r"(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?", t)
    if m:
        y = today.year
        d = date(y, int(m.group(1)), int(m.group(2)))
        if d < today:
            d = date(y + 1, int(m.group(1)), int(m.group(2)))
        return d, ""

    m = re.search(r"(\d{1,2})[\/\-](\d{1,2})(?!\d)", t)
    if m and 1 <= int(m.group(1)) <= 12 and 1 <= int(m.group(2)) <= 31:
        y = today.year
        d = date(y, int(m.group(1)), int(m.group(2)))
        if d < today:
            d = date(y + 1, int(m.group(1)), int(m.group(2)))
        return d, ""

    return today + timedelta(days=7), "默认按一周后估算"


def extract_days(text: str, default: int = 3) -> int:
    m = re.search(r"(\d+)\s*天", text or "")
    if m:
        return max(1, min(5, int(m.group(1))))
    m = re.search(r"(\d+)\s*日游", text or "")
    if m:
        return max(1, min(5, int(m.group(1))))
    return default


def extract_budget(text: str, default: str = "comfort") -> str:
    t = text or ""
    if any(k in t for k in ("豪华", "奢侈", "高端", "轻奢", "VIP")):
        return "luxury"
    if any(k in t for k in ("经济", "穷游", "便宜", "省钱", "性价比")):
        return "budget"
    return default


def extract_city_candidates(text: str) -> list[str]:
    t = text or ""
    candidates: list[str] = []
    for m in re.finditer(r"从([^，,。 ]+?)到([^，,。 ，]+)", t):
        candidates.append(m.group(1).strip())
        dest = re.sub(r"(，|,|。|出发|玩|去|，).*$", "", m.group(2).strip())
        candidates.append(dest)
    for m in re.finditer(r"去([^，,。 ]{2,8})", t):
        candidates.append(m.group(1).strip())
    return [c for c in candidates if c]


def detect_intent(text: str, has_trip: bool = False) -> str:
    t = text or ""
    if any(k in t for k in _ADJ_KEYWORDS) and has_trip:
        return "adjust"
    if any(k in t for k in ("帮我改", "调整一下", "改一下", "换个", "去掉", "改成")) and has_trip:
        return "adjust"
    if re.search(r"(从.+到.+)|((规划|计划|安排).*(行程|旅行|游玩))|(\d+\s*天)", t):
        return "create"
    if any(k in t for k in ("介绍", "为什么", "是什么", "有什么故事", "历史")):
        return "ask"
    return "chat"


def rule_changed_fields(text: str) -> list[str]:
    t = text or ""
    fields: list[str] = []
    city_candidates = extract_city_candidates(t)
    resolved_city_change = False
    if city_candidates:
        for c in city_candidates:
            token = (c or "").strip()
            if not token or re.fullmatch(r"[\d\-\./月日号年]*", token):
                continue
            if resolve_city(token) or match_city(token):
                resolved_city_change = True
                break
    m = re.search(r"(?:改到|换成|变成)([一-鿿A-Za-z]{2,8})", t)
    if m:
        target = m.group(1)
        if not re.search(r"^(今天|明天|后天|下周|下月|经济|豪华|舒适|预算)", target) and not re.match(r"^\d", target):
            if resolve_city(target) or match_city(target):
                resolved_city_change = True
    if resolved_city_change:
        fields.append("city")

    date_hit = bool(
        re.search(
            r"(\d+\s*月\s*\d+\s*[日号]?)|(20\d{2}[-/年])|(出发日期|推迟|提前|日期改|改到下周|改到明天|改到后天|几号)",
            t,
        )
    )
    if date_hit and not re.search(r"改到(经济|豪华|舒适|预算)", t):
        fields.append("date")
    if any(k in t for k in ("预算", "消费", "金额", "钱", "便宜", "贵", "花得", "豪华", "经济", "穷游")):
        fields.append("budget")
    if any(k in t for k in ("交通", "自驾", "高铁", "公交", "地铁", "打车", "轮渡", "游轮", "机票", "酒店", "住宿")):
        fields.append("transport")
    if any(k in t for k in ("美食", "火锅", "烤鸭", "小吃", "餐厅", "吃")):
        fields.append("food")
    if any(k in t for k in ("景点", "亲子", "去掉", "删除", "增加", "不想", "不去", "不要")):
        fields.append("attraction")
    if re.search(r"(\d+\s*天|天数|日游)", t):
        fields.append("days")
    return list(dict.fromkeys(fields))


def parse_query(text: str, today: date | None = None) -> dict[str, Any]:
    today = today or date.today()
    raw = text or ""
    notes: list[str] = []

    cities = extract_city_candidates(raw)
    departure = None
    destination = None
    resolved = []
    for c in cities:
        city = resolve_city(c)
        if city:
            resolved.append(city)
        else:
            matches = match_city(c)
            if matches:
                resolved.append(matches[0]["city"])
    # de-dup preserve order
    uniq = []
    seen = set()
    for c in resolved:
        if c["id"] not in seen:
            uniq.append(c)
            seen.add(c["id"])
    if len(uniq) >= 2:
        departure, destination = uniq[0], uniq[1]
    elif len(uniq) == 1:
        destination = uniq[0]
        notes.append("仅识别到一个城市，可能缺少出发地或目的地")

    d, date_note = parse_date_raw(raw, today)
    if date_note:
        notes.append(date_note)
    days = extract_days(raw)
    budget = extract_budget(raw)
    prefer_sea = bool(re.search(r"轮渡|游轮|轮船|坐船|乘船|邮轮|渡轮", raw))

    return {
        "raw": raw,
        "departure": departure,
        "destination": destination,
        "date": d,
        "days": days,
        "budget": budget,
        "preferSea": prefer_sea,
        "notes": notes,
        "intent_hint": detect_intent(raw, has_trip=bool(departure and destination)),
    }


def build_travel_text(
    departure: str,
    destination: str,
    days: int,
    budget: str,
    date_str: str = "",
) -> str:
    parts = [f"从{departure}到{destination}"]
    if date_str:
        parts.append(f"{date_str}出发")
    parts.append(f"玩{days}天")
    parts.append(f"{budget}档")
    return "，".join(parts)
