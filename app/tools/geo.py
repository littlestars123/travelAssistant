"""Geo helpers for transport planning."""

from __future__ import annotations

import math
from typing import Any


def haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lon1, lat1 = a
    lon2, lat2 = b
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    h = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def rail_distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    return round(haversine_km(a, b) * 1.18, 1)


def format_duration(hours: float) -> str:
    h = max(0.0, float(hours))
    ih = int(h)
    im = int(round((h - ih) * 60))
    if im == 60:
        ih += 1
        im = 0
    if ih == 0:
        return f"{im}分钟"
    if im == 0:
        return f"{ih}小时"
    return f"{ih}小时{im}分钟"


def fmt_money(n: float) -> str:
    try:
        v = float(n)
    except Exception:
        return "—"
    if abs(v - round(v)) < 1e-6:
        return f"¥{int(round(v))}"
    return f"¥{v:.1f}"


def seeded_rand(seed: str):
    h = 2166136261
    for ch in seed:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    state = h or 1

    def _rand() -> float:
        nonlocal state
        state = (1664525 * state + 1013904223) & 0xFFFFFFFF
        return state / 0x100000000

    return _rand


def city_coords(city: dict[str, Any]) -> tuple[float, float]:
    coords = city.get("coords") or [0, 0]
    return float(coords[0]), float(coords[1])
