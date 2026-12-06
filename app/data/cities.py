"""City dataset loader + fuzzy matching + dynamic registration."""

from __future__ import annotations

import json
import re
import threading
from pathlib import Path
from typing import Any

from app.config import get_settings

_lock = threading.RLock()
_CITIES: list[dict[str, Any]] = []
_BY_ID: dict[str, dict[str, Any]] = {}
_LOOKUP: dict[str, dict[str, Any]] = {}
_VERSION = 1
_LOADED = False

DEFAULT_HOTELS = {
    "budget": {"name": "市中心经济型酒店", "price": 240, "desc": "性价比之选，交通便利"},
    "comfort": {"name": "市区舒适型酒店", "price": 480, "desc": "位置方便，设施齐全"},
    "luxury": {"name": "城市地标豪华酒店", "price": 1500, "desc": "高品质服务与景观"},
}


def _index_city(city: dict[str, Any]) -> None:
    _BY_ID[city["id"]] = city
    _LOOKUP[str(city.get("name", "")).lower()] = city
    _LOOKUP[str(city.get("pinyin", "")).lower()] = city
    for alias in city.get("aliases") or []:
        _LOOKUP[str(alias).lower()] = city


def load_cities(force: bool = False) -> list[dict[str, Any]]:
    global _LOADED, _CITIES
    with _lock:
        if _LOADED and not force:
            return list(_CITIES)
        path = Path(get_settings().cities_json)
        if path.exists():
            data = json.loads(path.read_text(encoding="utf-8"))
        else:
            data = []
        # 参考项目 corpus/seed 方式：启动时导入酒店/景点/文化增强数据
        try:
            from app.services.importer import enrich_all_cities

            data = enrich_all_cities(data)
        except Exception:
            data = list(data)
        _CITIES = list(data)
        _BY_ID.clear()
        _LOOKUP.clear()
        for c in _CITIES:
            _index_city(c)
        _LOADED = True
        return list(_CITIES)


def all_cities() -> list[dict[str, Any]]:
    load_cities()
    return list(_CITIES)


def city_version() -> int:
    return _VERSION


def register_dynamic_city(city: dict[str, Any]) -> dict[str, Any]:
    global _VERSION
    load_cities()
    if not city.get("id") or not city.get("name"):
        raise ValueError("动态城市数据不完整")
    with _lock:
        existing = get_city(city["id"]) or get_city(city["name"])
        if existing:
            return existing
        city.setdefault("pinyin", city["id"])
        city.setdefault("aliases", [city["name"], city.get("pinyin", city["id"])])
        city.setdefault("province", "")
        city.setdefault("tier", "city")
        city.setdefault("tagline", "")
        city.setdefault("description", f"{city['name']}是值得探索的旅行目的地。")
        city.setdefault("highlights", [])
        city.setdefault("food", [{"name": "当地特色菜", "desc": "建议询问本地人或查看点评"}])
        city.setdefault("hotels", DEFAULT_HOTELS)
        city.setdefault("climate", {"hi": [10] * 12, "lo": [2] * 12, "rain": [5] * 12, "note": "气候数据估算"})
        city.setdefault("attractions", [])
        city.setdefault("culture", {"history": "", "stories": [], "customs": "", "figures": []})
        city.setdefault("dynamic", True)
        _CITIES.append(city)
        _index_city(city)
        _VERSION += 1
        return city


def get_city(key: str) -> dict[str, Any] | None:
    load_cities()
    if not key:
        return None
    k = str(key).strip()
    if k in _BY_ID:
        return _BY_ID[k]
    low = k.lower()
    if low in _LOOKUP:
        return _LOOKUP[low]
    return None


def match_city(query: str) -> list[dict[str, Any]]:
    load_cities()
    if not query:
        return []
    q = str(query).strip().lower()
    if not q:
        return []
    exact = _LOOKUP.get(q)
    if exact:
        return [{"city": exact, "score": 100}]
    results = []
    for city in _CITIES:
        names = [city.get("name", ""), city.get("pinyin", "")] + list(city.get("aliases") or [])
        names = [str(n).lower() for n in names if n]
        if q in names:
            results.append({"city": city, "score": 100})
            continue
        for n in names:
            if n in q or q in n:
                results.append({"city": city, "score": 60 + min(len(n), len(q))})
                break
        else:
            # pinyin initials
            py = str(city.get("pinyin") or "")
            initials = "".join(w[0] for w in re.split(r"[^a-z]+", py) if w)
            if q.isalpha() and initials and (q in initials or initials.startswith(q)):
                results.append({"city": city, "score": 40})
    results.sort(key=lambda x: x["score"], reverse=True)
    return results


def resolve_city(name: str) -> dict[str, Any] | None:
    if not name:
        return None
    direct = get_city(str(name).strip())
    if direct:
        return direct
    matches = match_city(str(name).strip())
    return matches[0]["city"] if matches else None


def city_brief(city: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": city.get("id"),
        "name": city.get("name"),
        "tagline": city.get("tagline", ""),
        "province": city.get("province", ""),
        "tier": city.get("tier", "city"),
        "builtin": bool(city.get("builtin")),
        "dynamic": bool(city.get("dynamic")),
        "highlights": (city.get("highlights") or [])[:5],
    }
