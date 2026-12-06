"""Culture stories package builder."""

from __future__ import annotations

from typing import Any

from app.data.cities import resolve_city


def build_culture(city_key: str) -> dict[str, Any]:
    city = resolve_city(city_key)
    if not city:
        raise ValueError(f"未找到城市「{city_key}」")
    c = city.get("culture") or {}
    attractions = list(city.get("attractions") or [])
    attractions.sort(key=lambda a: -float(a.get("rating") or 0))
    top_attractions = [
        {
            "name": a.get("name"),
            "type": a.get("type"),
            "rating": a.get("rating"),
            "desc": a.get("desc"),
            "story": a.get("story", ""),
        }
        for a in attractions[:3]
    ]
    stories = list(c.get("stories") or [])[:3]
    food_culture = [f"{f.get('name')}：{f.get('desc','')}" for f in (city.get("food") or [])]
    narrative = (
        f"来到{city.get('name')}，便踏入了{city.get('tagline') or '这座城市'}的世界。"
        f"{city.get('description') or ''} {c.get('history') or ''} "
        f"而这里的每一处街巷、每一道风味，都藏着说不尽的故事。"
    )
    return {
        "cityName": city.get("name"),
        "cityId": city.get("id"),
        "tagline": city.get("tagline", ""),
        "narrative": narrative.strip(),
        "history": c.get("history", ""),
        "stories": stories,
        "customs": c.get("customs", ""),
        "figures": c.get("figures") or [],
        "topAttractions": top_attractions,
        "foodCulture": food_culture,
        "isSkeleton": bool(city.get("builtin")) and not attractions,
    }
