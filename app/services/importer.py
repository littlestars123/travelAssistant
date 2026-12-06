"""Data import/seed service.

Reference-style configuration import (like ai-travel-agent corpus + seed):
- Merge HOTELS_CATALOG / SKELETON_ENRICHMENT / CORPUS_ATTRACTIONS into cities.json
- Fill skeleton cities so itinerary / weather / culture / hotels always have data
- Persist enriched cities.json for stable reload
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from app.config import get_settings
from app.corpus import CORPUS_ATTRACTIONS, DEFAULT_HOTELS_TEMPLATE, HOTELS_CATALOG, SKELETON_ENRICHMENT


def _normalize_attraction(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": item.get("name", ""),
        "type": item.get("type", "景点"),
        "rating": float(item.get("rating") or 4.3),
        "price": float(item.get("price") or 0),
        "hours": float(item.get("hours") or 2),
        "slot": item.get("slot") or "afternoon",
        "desc": item.get("desc") or "",
        "story": item.get("story") or "",
        "source": item.get("source") or "内置数据导入",
    }


def _normalize_hotels(hotels: Any, city_name: str) -> dict[str, dict[str, Any]]:
    src = hotels if isinstance(hotels, dict) else {}
    catalog = HOTELS_CATALOG.get(city_name) or {}
    out: dict[str, dict[str, Any]] = {}
    generic_names = {
        "市中心经济型酒店",
        "市区舒适型酒店",
        "城市地标豪华酒店",
        "市中心经济型酒店",
    }
    for tier in ("budget", "comfort", "luxury"):
        base = dict(DEFAULT_HOTELS_TEMPLATE[tier])
        if tier in catalog:
            base.update(catalog[tier])
        existing = src.get(tier) if isinstance(src.get(tier), dict) else None
        merged = dict(base)
        if existing and not catalog.get(tier):
            # no catalog for this city/tier — keep existing rich data
            for k, v in existing.items():
                if v not in (None, ""):
                    merged[k] = v
        elif existing and catalog.get(tier):
            # catalog wins for core identity fields; keep any extra keys from existing
            for k, v in existing.items():
                if k in ("name", "price", "desc", "area", "stars", "room_type"):
                    continue
                if v not in (None, ""):
                    merged[k] = v
            if existing.get("name") not in generic_names and catalog.get(tier, {}).get("name") in generic_names:
                # rare: existing is better than thin catalog entry
                for k in ("name", "price", "desc", "area", "stars", "room_type"):
                    if existing.get(k) not in (None, ""):
                        merged[k] = existing[k]
        elif catalog.get(tier):
            merged.update(catalog[tier])
        out[tier] = merged
        out[tier].setdefault("area", city_name + "市区")
        out[tier].setdefault("stars", 4 if tier == "comfort" else (3 if tier == "budget" else 5))
        out[tier].setdefault("room_type", "标准间")
        out[tier].setdefault("source", "酒店目录导入")
        out[tier]["tier"] = tier
    return out


def _hotel_options(city_name: str, hotels: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    options = []
    for tier, label in (("budget", "经济"), ("comfort", "舒适"), ("luxury", "豪华")):
        h = hotels.get(tier) or {}
        options.append(
            {
                "tier": tier,
                "tierLabel": label,
                "name": h.get("name"),
                "price": h.get("price"),
                "desc": h.get("desc", ""),
                "area": h.get("area", ""),
                "stars": h.get("stars"),
                "room_type": h.get("room_type", ""),
                "total_estimated": None,
            }
        )
    return options


def enrich_city(city: dict[str, Any]) -> dict[str, Any]:
    name = city.get("name") or ""
    enrich = SKELETON_ENRICHMENT.get(name) or {}

    # hotels always present — prefer catalog, then skeleton enrichment pack, then existing
    enrich_hotels = (enrich.get("hotels") if enrich else None) or {}
    src_hotels = dict(city.get("hotels") or {})
    for tier, h in enrich_hotels.items():
        if isinstance(h, dict):
            # enrichment acts as catalog-like source for skeleton cities
            src_hotels[tier] = {**(src_hotels.get(tier) or {}), **h}
    # temporarily inject enrichment into catalog lookup via merged src
    city["hotels"] = _normalize_hotels(src_hotels, name)
    # if catalog missing but enrichment had hotels, enrichment already applied via src_hotels
    # ensure skeleton enrichment core fields win when current still generic
    generic = {"市中心经济型酒店", "市区舒适型酒店", "城市地标豪华酒店"}
    if enrich_hotels:
        for tier, h in enrich_hotels.items():
            cur = city["hotels"].get(tier) or {}
            if cur.get("name") in generic or not cur.get("name"):
                city["hotels"][tier] = {**cur, **h, "tier": tier, "source": "骨架城市增强包"}
    city["hotel_options"] = _hotel_options(name, city["hotels"])

    # attractions
    attrs = list(city.get("attractions") or [])
    existing = {a.get("name") for a in attrs if a.get("name")}
    if (not attrs) and enrich.get("attractions"):
        attrs = [_normalize_attraction(a) for a in enrich["attractions"]]
        existing = {a.get("name") for a in attrs}
    for a in CORPUS_ATTRACTIONS.get(name) or []:
        if a.get("name") not in existing:
            attrs.append(_normalize_attraction(a))
            existing.add(a.get("name"))
    if not attrs:
        # guaranteed non-empty so itinerary never returns blank days
        attrs = [
            {
                "name": f"{name}城市漫步",
                "type": "街区",
                "rating": 4.2,
                "price": 0,
                "hours": 2,
                "slot": "afternoon",
                "desc": f"在{name}中心自由探索",
                "story": "",
                "source": "默认兜底",
            },
            {
                "name": f"{name}本地美食体验",
                "type": "美食",
                "rating": 4.3,
                "price": 80,
                "hours": 2,
                "slot": "evening",
                "desc": "尝试当地特色餐饮",
                "story": "",
                "source": "默认兜底",
            },
        ]
    city["attractions"] = attrs
    city["highlights"] = city.get("highlights") or [
        a["name"] for a in attrs[:5]
    ] or (enrich.get("highlights") or [])

    # food
    food = list(city.get("food") or [])
    if (not food or all(f.get("name") == "当地特色菜" for f in food)) and enrich.get("food"):
        food = list(enrich["food"])
    if not food:
        food = [{"name": f"{name}特色美食", "desc": "建议结合行程选择本地人气餐厅"}]
    city["food"] = food

    # culture / weather note
    culture = dict(city.get("culture") or {})
    if not culture.get("history") and enrich.get("culture"):
        culture.update(enrich["culture"])
    if not culture.get("history"):
        culture["history"] = f"{name}拥有独特的地方文化与生活节奏，值得一探。"
    if not culture.get("stories"):
        culture["stories"] = [
            f"{name}的城市记忆藏在街巷与节庆里。",
            f"探访{name}时，不妨放慢脚步，听听本地人的故事。",
        ]
    if not culture.get("customs"):
        culture["customs"] = "节庆与饮食习俗因时因地而异，出行前可关注当地活动。"
    if not culture.get("figures"):
        culture["figures"] = []
    city["culture"] = culture

    if not (city.get("climate") or {}).get("hi"):
        city["climate"] = {
            "hi": [8, 10, 15, 21, 26, 30, 31, 30, 26, 20, 14, 9],
            "lo": [0, 2, 6, 12, 17, 22, 24, 23, 18, 12, 6, 1],
            "rain": [3, 4, 6, 8, 10, 12, 14, 12, 8, 6, 4, 3],
            "note": "气候数据为默认估算，出行前请核对实时预报",
        }

    if enrich.get("tagline") and not city.get("tagline"):
        city["tagline"] = enrich["tagline"]
    if enrich.get("description") and (not city.get("description") or "是" == city.get("description")[:1]):
        # keep skeleton generic description only if still placeholder-like
        if city.get("builtin") or not city.get("attractions"):
            city["description"] = enrich["description"]

    city["data_imported"] = True
    city["builtin"] = bool(city.get("builtin")) and not enrich
    return city


def enrich_all_cities(cities: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [enrich_city(c) for c in cities]


def import_cities_to_file(force: bool = True) -> dict[str, Any]:
    """Load cities.json, enrich, write back. Returns import report."""
    settings = get_settings()
    path = Path(settings.cities_json)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        data = json.loads(path.read_text(encoding="utf-8"))
    else:
        data = []
    enriched = enrich_all_cities(data)
    path.write_text(json.dumps(enriched, ensure_ascii=False, indent=2), encoding="utf-8")
    with_attr = sum(1 for c in enriched if c.get("attractions"))
    with_culture = sum(1 for c in enriched if (c.get("culture") or {}).get("history"))
    with_hotels = sum(1 for c in enriched if c.get("hotel_options"))
    return {
        "cities": len(enriched),
        "with_attractions": with_attr,
        "with_culture": with_culture,
        "with_hotels": with_hotels,
        "hotels_catalog": len(HOTELS_CATALOG),
        "skeleton_enriched": len(SKELETON_ENRICHMENT),
        "file": str(path),
    }


def hotels_for_city(city_name: str) -> dict[str, Any]:
    from app.data.cities import resolve_city

    city = resolve_city(city_name)
    if not city:
        # pure catalog fallback
        catalog = HOTELS_CATALOG.get(city_name) or DEFAULT_HOTELS_TEMPLATE
        hotels = _normalize_hotels(catalog, city_name)
        return {
            "city": city_name,
            "hotels": hotels,
            "hotel_options": _hotel_options(city_name, hotels),
            "source": "酒店目录",
        }
    hotels = city.get("hotels") or _normalize_hotels({}, city_name)
    options = city.get("hotel_options") or _hotel_options(city_name, hotels)
    return {
        "city": city.get("name"),
        "cityId": city.get("id"),
        "hotels": hotels,
        "hotel_options": options,
        "source": "城市数据导入",
    }
