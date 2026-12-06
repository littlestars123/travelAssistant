"""Dynamic city fallback for out-of-library cities (LLM profile + skeleton merge)."""

from __future__ import annotations

import json
from typing import Any

from app.data.cities import get_city, register_dynamic_city, resolve_city
from app.llm import TravelLLM, extract_json

_SKELETON_PROMPT = """你是旅行数据助手。为城市「{city}」生成结构化城市画像，只输出 JSON：
{{
  "name": "{city}",
  "pinyin": "拼音",
  "province": "省份",
  "coords": [经度, 纬度],
  "tagline": "一句话标签",
  "description": "80字内简介",
  "highlights": ["特色1", "特色2", "特色3"],
  "food": [{{"name": "美食", "desc": "说明"}}],
  "hotels": {{
    "budget": {{"name": "经济酒店区", "price": 240, "desc": "..."}},
    "comfort": {{"name": "舒适酒店区", "price": 480, "desc": "..."}},
    "luxury": {{"name": "豪华酒店", "price": 1500, "desc": "..."}}
  }},
  "climate": {{
    "hi": [12个数字],
    "lo": [12个数字],
    "rain": [12个数字],
    "note": "气候特点"
  }},
  "attractions": [{{"name": "景点", "type": "类型", "rating": 4.5, "price": 50, "hours": 3, "slot": "morning", "desc": "...", "story": "背后故事"}}],
  "culture": {{"history": "历史", "stories": ["故事"], "customs": "民俗", "figures": ["人物"]}}
}}
说明：字段尽量完整；不确定的价格/坐标可估算；不要编造不存在的5A景区名。"""


async def ensure_city_profile(city_name: str, llm: TravelLLM | None) -> dict[str, Any]:
    """Resolve city; if skeleton/incomplete, enhance via LLM; if unknown, generate + register."""
    existing = resolve_city(city_name)
    if existing and not existing.get("builtin") and existing.get("attractions"):
        return existing
    if existing and not existing.get("builtin"):
        return existing

    profile: dict[str, Any] = {}
    if llm and llm.enabled:
        raw = await llm.complete(
            "你是旅行城市数据专家，只输出合法 JSON。",
            _SKELETON_PROMPT.format(city=city_name),
            json_mode=True,
            temperature=0.2,
            max_tokens=1600,
        )
        profile = extract_json(raw) or {}
    if not profile and existing:
        return existing
    if not profile:
        # offline skeleton
        base = existing or {
            "id": _slug(city_name),
            "name": city_name,
            "pinyin": _slug(city_name),
            "aliases": [city_name],
            "province": "",
            "coords": [116.4, 39.9],
            "tier": "city",
            "hotels": {
                "budget": {"name": "市中心经济型酒店", "price": 240, "desc": "交通便利"},
                "comfort": {"name": "市区舒适型酒店", "price": 480, "desc": "设施齐全"},
                "luxury": {"name": "城市豪华酒店", "price": 1500, "desc": "高品质"},
            },
            "climate": {"hi": [8, 10, 15, 21, 26, 30, 31, 30, 26, 20, 14, 9], "lo": [0, 2, 6, 12, 17, 22, 24, 23, 18, 12, 6, 1], "rain": [3, 4, 6, 8, 10, 12, 14, 12, 8, 6, 4, 3], "note": "气候数据估算"},
        }
        return base

    # merge with skeleton coords/climate if LLM omitted them
    merged = dict(profile)
    existing = existing or get_city(city_name)
    if existing:
        merged.setdefault("id", existing.get("id"))
        merged.setdefault("coords", existing.get("coords"))
        if not merged.get("climate") or len((merged.get("climate") or {}).get("hi") or []) < 12:
            merged["climate"] = existing.get("climate")
        merged.setdefault("hotels", existing.get("hotels"))
        for key in ("food", "attractions", "highlights"):
            if not merged.get(key):
                merged[key] = existing.get(key) or []
        if not (merged.get("culture") or {}).get("history"):
            merged["culture"] = existing.get("culture") or merged.get("culture") or {}
    merged.setdefault("id", _slug(city_name))
    merged.setdefault("name", city_name)
    merged["builtin"] = False
    merged["dynamic"] = True
    merged["llmGenerated"] = True
    return register_dynamic_city(merged)


def _slug(name: str) -> str:
    # stable-ish id for dynamic cities
    import hashlib

    return "dyn_" + hashlib.md5(name.encode("utf-8")).hexdigest()[:8]


async def parse_intent_llm(text: str, llm: TravelLLM | None) -> dict[str, Any]:
    if not llm or not llm.enabled:
        return {}
    system = "提取旅行意图，只输出 JSON：{\"departure\":\"\",\"destination\":\"\",\"date\":\"YYYY-MM-DD\",\"days\":3,\"budget\":\"comfort\"}"
    raw = await llm.complete(system, text, json_mode=True, temperature=0.1, max_tokens=400)
    data = extract_json(raw) or {}
    return {
        "departure": data.get("departure"),
        "destination": data.get("destination"),
        "date": data.get("date"),
        "days": int(data.get("days") or 3),
        "budget": data.get("budget") or "comfort",
    }


def enhance_profile_note(city: dict[str, Any]) -> str:
    if city.get("llmGenerated"):
        return f"{city.get('name')}城市资料由 LLM 生成（估算数据）"
    if city.get("builtin") and not city.get("attractions"):
        return f"{city.get('name')}为内置骨架数据，内容字段可能较少"
    return ""
