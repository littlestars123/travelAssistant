"""Transport route planner: train / night / flight / ferry / cruise."""

from __future__ import annotations

from typing import Any

from app.data.cities import all_cities, city_version, resolve_city
from app.tools.geo import city_coords, fmt_money, format_duration, rail_distance_km, seeded_rand

MODES = {
    "train": {"name": "高铁", "emoji": "🚄", "speed": 290, "basePrice": 0.46, "timeExtra": 0.6, "priceExtra": 5},
    "night": {"name": "夜车卧铺", "emoji": "🛏️", "speed": 95, "basePrice": 0.38, "timeExtra": 1.0, "priceExtra": 10},
    "flight": {"name": "飞机", "emoji": "✈️", "speed": 750, "basePrice": 0.62, "timeExtra": 2.2, "priceExtra": 150},
    "ferry": {"name": "轮渡", "emoji": "⛴️", "speed": 0, "basePrice": 0, "timeExtra": 0, "priceExtra": 0},
    "cruise": {"name": "游轮", "emoji": "🚢", "speed": 0, "basePrice": 0, "timeExtra": 0, "priceExtra": 0},
}

HUBS = {"beijing", "shanghai", "guangzhou", "chengdu", "xian", "wuhan"}

SPECIAL_SEA = [
    {"from": "qingdao", "to": "dalian", "type": "ferry", "duration": 7, "cost": 260, "name": "渤海轮渡", "note": "夕发朝至，海上可看日出"},
    {"from": "dalian", "to": "qingdao", "type": "ferry", "duration": 7, "cost": 260, "name": "渤海轮渡", "note": "夕发朝至，海上可看日出"},
    {"from": "xiamen", "to": "hongkong", "type": "ferry", "duration": 4, "cost": 380, "name": "高速客轮", "note": "穿行南海，海景一路相伴"},
    {"from": "hongkong", "to": "xiamen", "type": "ferry", "duration": 4, "cost": 380, "name": "高速客轮", "note": "穿行南海，海景一路相伴"},
    {"from": "hongkong", "to": "sanya", "type": "cruise", "duration": 36, "cost": 2200, "name": "丽星邮轮", "note": "一价全包：船票+餐饮+娱乐，海上过夜"},
    {"from": "sanya", "to": "hongkong", "type": "cruise", "duration": 36, "cost": 2200, "name": "丽星邮轮", "note": "一价全包：船票+餐饮+娱乐，海上过夜"},
    {"from": "chongqing", "to": "wuhan", "type": "cruise", "duration": 72, "cost": 1500, "name": "长江三峡游轮", "note": "穿行三峡画廊，含船票+船上餐饮，3天2晚"},
    {"from": "wuhan", "to": "chongqing", "type": "cruise", "duration": 72, "cost": 1500, "name": "长江三峡游轮", "note": "穿行三峡画廊，含船票+船上餐饮，3天2晚"},
]


def _rail_modes_for(dist: float) -> list[str]:
    modes = []
    if dist <= 1900:
        modes.append("train")
    if 700 <= dist <= 2200:
        modes.append("night")
    return modes


def _edge(a: dict[str, Any], b: dict[str, Any], mode: str) -> dict[str, Any]:
    dist = rail_distance_km(city_coords(a), city_coords(b))
    defm = MODES[mode]
    duration = dist / defm["speed"] + defm["timeExtra"]
    cost = round(dist * defm["basePrice"] + defm["priceExtra"])
    rnd = seeded_rand(f"{a['id']}-{b['id']}-{mode}")
    if mode == "train":
        name = f"G{int(rnd() * 8000) + 1000}次 高铁"
        note = "全程高速，快捷舒适" if dist <= 1200 else "长途高铁，建议选靠窗座"
    elif mode == "night":
        name = f"Z{int(rnd() * 900) + 100}次 夕发朝至"
        note = "晚上出发清晨到达，省一晚住宿"
    else:
        name = f"{a.get('name')}→{b.get('name')}航班"
        note = "含机场往返与安检时间，长距离更划算"
    return {
        "from": a["id"],
        "to": b["id"],
        "type": mode,
        "duration": duration,
        "cost": cost,
        "name": name,
        "note": note,
        "dist": dist,
        "direct": True,
    }


def _all_edges() -> list[dict[str, Any]]:
    cities = all_cities()
    edges: list[dict[str, Any]] = []
    for i, a in enumerate(cities):
        for j, b in enumerate(cities):
            if i == j:
                continue
            dist = rail_distance_km(city_coords(a), city_coords(b))
            for m in _rail_modes_for(dist):
                edges.append(_edge(a, b, m))
            if dist >= 250:
                edges.append(_edge(a, b, "flight"))
    edges.extend(SPECIAL_SEA)
    return edges


_EDGE_CACHE: dict[int, list[dict[str, Any]]] = {}


def _edges() -> list[dict[str, Any]]:
    v = city_version()
    if v not in _EDGE_CACHE:
        _EDGE_CACHE[v] = _all_edges()
        # keep memory bounded
        if len(_EDGE_CACHE) > 4:
            for k in list(_EDGE_CACHE.keys())[:2]:
                _EDGE_CACHE.pop(k, None)
    return _EDGE_CACHE[v]


def _leg_view(edge: dict[str, Any]) -> dict[str, Any]:
    t = edge.get("type", "train")
    defm = MODES.get(t, MODES["train"])
    return {
        "from": edge.get("from"),
        "to": edge.get("to"),
        "mode": t,
        "modeName": defm["name"],
        "emoji": defm["emoji"],
        "name": edge.get("name"),
        "note": edge.get("note", ""),
        "timeText": format_duration(edge.get("duration", 0)),
        "costText": fmt_money(edge.get("cost", 0)),
        "durationHours": round(float(edge.get("duration", 0)), 2),
        "cost": edge.get("cost", 0),
    }


def _route_to_dict(route: dict[str, Any]) -> dict[str, Any]:
    legs = route.get("legs") or []
    transfers = max(0, len(legs) - 1)
    total_d = sum(float(l.get("duration", 0) or 0) for l in legs)
    total_c = sum(float(l.get("cost", 0) or 0) for l in legs)
    return {
        "title": route.get("title"),
        "type": route.get("type"),
        "transfers": transfers,
        "timeText": format_duration(total_d),
        "costText": fmt_money(total_c),
        "durationHours": round(total_d, 2),
        "cost": int(total_c) if abs(total_c - round(total_c)) < 0.5 else round(total_c),
        "legs": [_leg_view(l) for l in legs],
        "note": route.get("note", ""),
    }


def plan_routes(from_id: str, to_id: str, top_k: int = 5, prefer_sea: bool = False) -> dict[str, Any]:
    src = resolve_city(from_id)
    dst = resolve_city(to_id)
    if not src or not dst:
        raise ValueError("未找到出发地或目的地")
    if src["id"] == dst["id"]:
        raise ValueError("出发地与目的地相同")

    edges = _edges()
    by_pair: dict[str, list[dict[str, Any]]] = {}
    for e in edges:
        by_pair.setdefault(f"{e['from']}>{e['to']}", []).append(e)

    routes: list[dict[str, Any]] = []

    # direct
    for e in by_pair.get(f"{src['id']}>{dst['id']}", []):
        mode = e.get("type")
        title = f"{MODES[mode]['emoji']} {MODES[mode]['name']}直达"
        if mode in ("ferry", "cruise"):
            title = f"{MODES[mode]['emoji']} {e.get('name') or MODES[mode]['name']}"
        routes.append({"title": title, "type": f"direct_{mode}", "legs": [e], "note": e.get("note", "")})

    # all-rail transfer
    if not any(r["type"] == "direct_train" or r["type"] == "direct_night" for r in routes):
        for hub_city in all_cities():
            hid = hub_city["id"]
            if hid in (src["id"], dst["id"]):
                continue
            first = [e for e in by_pair.get(f"{src['id']}>{hid}", []) if e["type"] in ("train", "night")]
            second = [e for e in by_pair.get(f"{hid}>{dst['id']}", []) if e["type"] in ("train", "night")]
            if first and second:
                e1 = min(first, key=lambda x: x["duration"] + x["cost"] * 0.02)
                e2 = min(second, key=lambda x: x["duration"] + x["cost"] * 0.02)
                routes.append(
                    {
                        "title": f"🚄 铁路中转 · {hub_city['name']}",
                        "type": "rail_transfer",
                        "legs": [e1, e2],
                        "note": f"在{hub_city['name']}中转，铁路衔接",
                    }
                )

    # air-rail intermodal via hubs
    for hub in HUBS:
        if hub in (src["id"], dst["id"]):
            continue
        hub_city = next((c for c in all_cities() if c["id"] == hub), None)
        if not hub_city:
            continue
        air = [e for e in by_pair.get(f"{src['id']}>{hub}", []) if e["type"] == "flight"]
        rail = [e for e in by_pair.get(f"{hub}>{dst['id']}", []) if e["type"] in ("train", "night")]
        if air and rail:
            e1 = min(air, key=lambda x: x["duration"])
            e2 = min(rail, key=lambda x: x["duration"])
            routes.append(
                {
                    "title": f"✈️🚄 空铁联运 · 经{hub_city['name']}",
                    "type": "air_rail",
                    "legs": [e1, e2],
                    "note": "飞机+高铁组合，兼顾速度与覆盖",
                }
            )

    # sea preferred boost
    if prefer_sea:
        routes.sort(key=lambda r: (0 if ("ferry" in r["type"] or "cruise" in r["type"] or "游轮" in r["title"] or "轮渡" in r["title"]) else 1, r["durationHours"] if "durationHours" in r else sum(l["duration"] for l in r["legs"])))
    else:
        routes.sort(key=lambda r: (sum(l.get("duration", 0) for l in r["legs"]), sum(l.get("cost", 0) for l in r["legs"])))

    # diversify titles
    seen_types: set[str] = set()
    diverse: list[dict[str, Any]] = []
    for r in routes:
        key = r["type"]
        if key in seen_types and len(diverse) >= 3:
            continue
        seen_types.add(key)
        diverse.append(r)
        if len(diverse) >= max(3, top_k):
            break

    views = [_route_to_dict(r) for r in diverse]
    if not views:
        # fallback generic
        dist = rail_distance_km(city_coords(src), city_coords(dst))
        hours = dist / 290 + 1
        cost = int(dist * 0.46 + 40)
        views = [
            {
                "title": "🚄 建议高铁出行",
                "type": "fallback",
                "transfers": 0,
                "timeText": format_duration(hours),
                "costText": fmt_money(cost),
                "durationHours": hours,
                "cost": cost,
                "legs": [
                    {
                        "from": src["id"],
                        "to": dst["id"],
                        "mode": "train",
                        "modeName": "高铁",
                        "emoji": "🚄",
                        "name": "高铁（估算）",
                        "note": "数据估算，以12306为准",
                        "timeText": format_duration(hours),
                        "costText": fmt_money(cost),
                        "durationHours": hours,
                        "cost": cost,
                    }
                ],
                "note": "自动兜底方案",
            }
        ]

    recommend = f"已为 {src['name']} → {dst['name']} 规划 {len(views)} 套交通方案"
    if prefer_sea:
        recommend += "，并优先展示水上交通"
    sea = [v for v in views if v["type"].endswith("ferry") or v["type"].endswith("cruise")]
    if sea:
        recommend = f"优先推荐 {sea[0]['title']}：{sea[0]['timeText']}，{sea[0]['costText']}"
    else:
        recommend += f"；最快约 {views[0]['timeText']}，{views[0]['costText']}"

    return {
        "from": {"id": src["id"], "name": src["name"]},
        "to": {"id": dst["id"], "name": dst["name"]},
        "routes": views,
        "recommend": recommend,
        "preferSea": prefer_sea,
        "dataVersion": city_version(),
    }
