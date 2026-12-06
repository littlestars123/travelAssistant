"""OpenAI-compatible LLM client with token accounting and demo fallback."""

from __future__ import annotations

import json
import re
from typing import Any

import httpx

from app.config import Settings, get_settings
from app.observability.metrics import metrics

_INSTANCES: dict[str, "TravelLLM"] = {}


class TravelLLM:
    def __init__(self, settings: Settings | None = None, overrides: dict[str, Any] | None = None) -> None:
        self.settings = settings or get_settings()
        self.overrides = overrides or {}
        self.last_usage: dict[str, int] = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
        self.last_mode = "demo"

    @property
    def enabled(self) -> bool:
        if self.overrides.get("enabled") is False:
            return False
        key = self.overrides.get("apiKey") or self.settings.openai_api_key
        mode = self.settings.llm_mode
        if self.overrides.get("baseURL") or self.overrides.get("apiKey"):
            return True
        return mode == "openai" and bool(key)

    def _resolved(self) -> tuple[str, str, str]:
        base = self.overrides.get("baseURL") or self.settings.openai_base_url
        key = self.overrides.get("apiKey") or self.settings.openai_api_key
        model = self.overrides.get("model") or self.settings.model_name
        return base.rstrip("/"), key, model

    async def complete(
        self,
        system: str,
        user: str,
        *,
        temperature: float = 0.3,
        json_mode: bool = False,
        max_tokens: int = 1200,
    ) -> str:
        if not self.enabled:
            self.last_mode = "demo"
            self.last_usage = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
            return demo_complete(system, user)
        base, key, model = self._resolved()
        url = f"{base}/chat/completions"
        headers = {
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }
        payload: dict[str, Any] = {
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        try:
            async with httpx.AsyncClient(timeout=self.settings.request_timeout) as client:
                resp = await client.post(url, headers=headers, json=payload)
                if resp.status_code >= 400 and json_mode:
                    payload.pop("response_format", None)
                    resp = await client.post(url, headers=headers, json=payload)
                resp.raise_for_status()
                data = resp.json()
            usage = data.get("usage") or {}
            pt = int(usage.get("prompt_tokens", 0) or 0)
            ct = int(usage.get("completion_tokens", 0) or 0)
            self.last_usage = {
                "prompt_tokens": pt,
                "completion_tokens": ct,
                "total_tokens": pt + ct,
            }
            metrics.record_llm_usage(pt, ct)
            self.last_mode = "llm"
            return data["choices"][0]["message"]["content"] or ""
        except Exception as exc:  # noqa: BLE001
            self.last_mode = "demo"
            self.last_usage = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
            # graceful fallback keeps agent alive
            if "谢谢" in user or "你好" in user:
                return "好的，随时告诉我你想去哪里玩。"
            return demo_complete(system, user, note=f"llm_error:{type(exc).__name__}")


def get_llm(settings: Settings | None = None, overrides: dict[str, Any] | None = None) -> TravelLLM:
    if overrides:
        return TravelLLM(settings or get_settings(), overrides)
    s = settings or get_settings()
    key = f"{s.llm_mode}:{s.openai_base_url}:{s.model_name}"
    if key not in _INSTANCES:
        _INSTANCES[key] = TravelLLM(s)
    return _INSTANCES[key]


def extract_json(text: str) -> dict[str, Any] | None:
    if not text:
        return None
    try:
        data = json.loads(text)
        return data if isinstance(data, dict) else None
    except Exception:
        pass
    match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if match:
        try:
            data = json.loads(match.group(1))
            return data if isinstance(data, dict) else None
        except Exception:
            pass
    match = re.search(r"\{[\s\S]*\}", text)
    if match:
        try:
            data = json.loads(match.group())
            return data if isinstance(data, dict) else None
        except Exception:
            return None
    return None


def demo_complete(system: str, user: str, note: str = "") -> str:
    """Deterministic offline responses for planning/chat demos."""
    u = user or ""
    if "谢谢" in u or "你好" in u:
        return "好的，随时告诉我你想去哪里玩。"
    if "计划" in system or "JSON" in system or "意图" in system or "intent" in system.lower():
        # try parse travel intent from user text with lightweight heuristics
        dep = None
        dst = None
        m = re.search(r"从([^，,。 ]+?)到([^，,。 ]+)", u)
        if m:
            dep, dst = m.group(1), m.group(2)
        days_m = re.search(r"(\d+)\s*天", u)
        days = int(days_m.group(1)) if days_m else 3
        budget = "comfort"
        if any(k in u for k in ("经济", "穷游", "便宜")):
            budget = "budget"
        if any(k in u for k in ("豪华", "奢侈", "高端")):
            budget = "luxury"
        date_m = re.search(r"(20\d{2})[-/年](\d{1,2})[-/月](\d{1,2})", u)
        date = (
            f"{date_m.group(1)}-{int(date_m.group(2)):02d}-{int(date_m.group(3)):02d}"
            if date_m
            else None
        )
        intent = "create" if dep and dst else "chat"
        steps = []
        if dep and dst:
            steps = [
                {"tool": "plan_transport", "args": {"from": dep, "to": dst}, "purpose": "交通"},
                {"tool": "plan_itinerary", "args": {"city": dst, "date": date or "", "days": days, "budget": budget}, "purpose": "行程"},
                {"tool": "get_weather_advice", "args": {"city": dst, "date": date or "", "days": days}, "purpose": "天气"},
                {"tool": "get_culture_stories", "args": {"city": dst}, "purpose": "文化"},
            ]
        payload = {
            "analysis": "demo rules extract intent",
            "rewritten_text": u.strip(),
            "keywords": [],
            "intent": intent,
            "params": {
                "departure": dep,
                "destination": dst,
                "date": date,
                "days": days,
                "budget": budget,
            },
            "changed_fields": [],
            "steps": steps,
        }
        return json.dumps(payload, ensure_ascii=False)
    return (
        "我会用本地确定性引擎完成交通、行程、天气与文化规划。"
        "配置 LLM 后将启用 plan-execute 增强与多轮记忆优化。"
        + (f" ({note})" if note else "")
    )
