"""Hotel tools + catalog import."""

from __future__ import annotations

from typing import Any

from app.observability.metrics import metrics
from app.services.importer import hotels_for_city


def get_hotels(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = args or {}
    city = str(args.get("city") or "")
    budget = str(args.get("budget") or "")
    days = int(args.get("days") or 1)
    try:
        data = hotels_for_city(city)
        options = data.get("hotel_options") or []
        nights = max(0, days - 1)
        for opt in options:
            try:
                price = float(opt.get("price") or 0)
            except Exception:
                price = 0
            opt["total_estimated"] = int(price * nights)
            opt["nights"] = nights
        if budget in ("budget", "comfort", "luxury"):
            data["recommended"] = next((o for o in options if o.get("tier") == budget), options[0] if options else None)
        else:
            data["recommended"] = next((o for o in options if o.get("tier") == "comfort"), options[0] if options else None)
        data["nights"] = nights
        metrics.record_tool("get_hotels")
        return {"ok": True, "tool": "get_hotels", "data": data}
    except Exception as exc:  # noqa: BLE001
        metrics.record_tool("get_hotels")
        return {"ok": False, "tool": "get_hotels", "error": str(exc)}
