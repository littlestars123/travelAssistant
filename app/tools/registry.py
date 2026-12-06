"""Tool registry wrapping deterministic engines for LangGraph specialists."""

from __future__ import annotations

from typing import Any, Callable

from app.data.cities import all_cities, city_brief, resolve_city
from app.observability.metrics import metrics
from app.tools.culture import build_culture
from app.tools.itinerary import build_itinerary
from app.tools.transport import plan_routes
from app.tools.weather import build_weather


def _safe(fn: Callable[[], Any], name: str) -> dict[str, Any]:
    try:
        data = fn()
        metrics.record_tool(name)
        return {"ok": True, "tool": name, "data": data}
    except Exception as exc:  # noqa: BLE001
        metrics.record_tool(name)
        return {"ok": False, "tool": name, "error": str(exc)}


def list_cities(args: dict[str, Any] | None = None) -> dict[str, Any]:
    return _safe(lambda: [city_brief(c) for c in all_cities()], "list_cities")


def get_city_profile(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = args or {}

    def run():
        c = resolve_city(str(args.get("city") or ""))
        if not c:
            raise ValueError(f"未找到城市「{args.get('city')}」")
        return {
            "name": c.get("name"),
            "tagline": c.get("tagline", ""),
            "description": c.get("description", ""),
            "highlights": c.get("highlights") or [],
            "climateNote": (c.get("climate") or {}).get("note", ""),
            "foods": [f"{f.get('name')}：{f.get('desc','')}" for f in (c.get("food") or [])],
            "hotels": c.get("hotels") or {},
        }

    return _safe(run, "get_city_profile")


def tool_plan_transport(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = args or {}
    prefer_sea = bool(args.get("preferSea") or args.get("prefer_sea"))
    return _safe(
        lambda: plan_routes(
            str(args.get("from") or args.get("departure") or ""),
            str(args.get("to") or args.get("destination") or ""),
            top_k=int(args.get("top_k") or 5),
            prefer_sea=prefer_sea,
        ),
        "plan_transport",
    )


def tool_plan_itinerary(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = args or {}
    return _safe(
        lambda: build_itinerary(
            str(args.get("city") or ""),
            args.get("date") or "",
            int(args.get("days") or 3),
            str(args.get("budget") or "comfort"),
        ),
        "plan_itinerary",
    )


def tool_get_weather(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = args or {}
    return _safe(
        lambda: build_weather(
            str(args.get("city") or ""),
            args.get("date") or "",
            int(args.get("days") or 3),
        ),
        "get_weather_advice",
    )


def tool_get_culture(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = args or {}
    return _safe(lambda: build_culture(str(args.get("city") or "")), "get_culture_stories")


def tool_get_hotels(args: dict[str, Any] | None = None) -> dict[str, Any]:
    from app.tools.hotels import get_hotels

    return get_hotels(args or {})


TOOLS = [
    {
        "name": "list_cities",
        "desc": "列出支持的城市（名称+标签）。",
        "args": [],
        "fn": list_cities,
    },
    {
        "name": "get_city_profile",
        "desc": "获取城市简介、特色、气候、美食与酒店。",
        "args": ["city"],
        "fn": get_city_profile,
    },
    {
        "name": "plan_transport",
        "desc": "规划多交通方式路线（高铁/夜车/飞机/轮渡/游轮）。",
        "args": ["from", "to"],
        "optional_args": ["preferSea"],
        "fn": tool_plan_transport,
    },
    {
        "name": "plan_itinerary",
        "desc": "生成逐日行程（景点/餐饮/酒店/预算）。",
        "args": ["city", "date", "days"],
        "optional_args": ["budget"],
        "fn": tool_plan_itinerary,
    },
    {
        "name": "get_weather_advice",
        "desc": "天气概况、穿搭分档与装备建议。",
        "args": ["city", "date"],
        "optional_args": ["days"],
        "fn": tool_get_weather,
    },
    {
        "name": "get_culture_stories",
        "desc": "城市历史、传说、景点故事、民俗。",
        "args": ["city"],
        "fn": tool_get_culture,
    },
    {
        "name": "get_hotels",
        "desc": "获取城市酒店目录（经济/舒适/豪华三档，含区域/星级/估价）。",
        "args": ["city"],
        "optional_args": ["budget", "days"],
        "fn": tool_get_hotels,
    },
]

_TOOL_INDEX = {t["name"]: t for t in TOOLS}


def call_tool(name: str, args: dict[str, Any] | None = None) -> dict[str, Any]:
    tool = _TOOL_INDEX.get(name)
    if not tool:
        return {"ok": False, "tool": name, "error": f"未知工具「{name}」"}
    return tool["fn"](args or {})


def tool_descriptions() -> str:
    lines = []
    for t in TOOLS:
        req = ",".join(t.get("args") or [])
        opt = ",".join(t.get("optional_args") or [])
        arg_desc = f"必填[{req}]" + (f" 可选[{opt}]" if opt else "")
        lines.append(f"- {t['name']}: {t['desc']} {arg_desc}")
    return "\n".join(lines)


def execute_steps(steps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    results = []
    for step in steps:
        if not step or not step.get("tool"):
            continue
        results.append(call_tool(str(step.get("tool")), step.get("args") or {}))
    return results
