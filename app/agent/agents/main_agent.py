"""Main agent planning with compressed context + rule fallback."""

from __future__ import annotations

import json
import re
from datetime import date, timedelta
from typing import Any

from app.llm import TravelLLM, extract_json
from app.memory.compressor import ContextCompressor
from app.observability.metrics import metrics
from app.services.parse import detect_intent, extract_budget, extract_days, parse_date_raw, rule_changed_fields
from app.tools.registry import tool_descriptions

PLAN_SYSTEM = (
    "你是旅行规划主 Agent。基于压缩上下文改写用户请求并制定最小执行计划。"
    "铁律：禁止编造价格/车次/景点/气温；intent 只能是 create/adjust/ask/chat。"
    "只输出 JSON。"
)


def build_plan_prompt(user_input: str, working_memory: dict[str, Any], has_trip: bool) -> str:
    tools = tool_descriptions()
    wm = {
        "intent": working_memory.get("intent"),
        "departure": working_memory.get("departure"),
        "destination": working_memory.get("destination"),
        "date": working_memory.get("date"),
        "days": working_memory.get("days"),
        "budget": working_memory.get("budget"),
    }
    return f"""用户输入：{user_input}
工作记忆：{json.dumps(wm, ensure_ascii=False)}
是否已有行程：{has_trip}

请输出 JSON：
{{
  "rewritten_text": "清晰改写",
  "keywords": ["..."],
  "intent": "create|adjust|ask|chat",
  "params": {{
    "departure": "城市或null",
    "destination": "城市或null",
    "date": "YYYY-MM-DD或null",
    "days": 3,
    "budget": "budget|comfort|luxury",
    "preferSea": false
  }},
  "changed_fields": ["date","budget",...],
  "steps": [{{"tool":"plan_transport","args":{{"from":"北京","to":"杭州"}},"purpose":"交通"}}]
}}

可用工具：
{tools}

调整模式时 changed_fields 必须精简；create 模式 steps 覆盖需要的工具即可。
ask/chat 可以 steps 为空。
"""


def rule_plan(user_input: str, has_trip: bool, working_memory: dict[str, Any]) -> dict[str, Any]:
    text = " ".join((user_input or "").split())
    intent = detect_intent(text, has_trip=has_trip)
    # rule parse cities/date/days/budget
    from app.services.parse import parse_query

    parsed = parse_query(text)
    dep = (parsed.get("departure") or {}).get("name") or working_memory.get("departure")
    dst = (parsed.get("destination") or {}).get("name") or working_memory.get("destination")
    d = parsed.get("date")
    date_s = d.isoformat() if isinstance(d, date) else working_memory.get("date")
    days = parsed.get("days") or working_memory.get("days") or 3
    budget = parsed.get("budget") or working_memory.get("budget") or "comfort"
    prefer_sea = bool(parsed.get("preferSea"))
    changed = rule_changed_fields(text) if intent == "adjust" else []

    steps: list[dict[str, Any]] = []
    if intent == "create" and dep and dst:
        steps = [
            {"tool": "plan_transport", "args": {"from": dep, "to": dst, "preferSea": prefer_sea}, "purpose": "交通"},
            {"tool": "plan_itinerary", "args": {"city": dst, "date": date_s or "", "days": days, "budget": budget}, "purpose": "行程"},
            {"tool": "get_hotels", "args": {"city": dst, "budget": budget, "days": days}, "purpose": "酒店"},
            {"tool": "get_weather_advice", "args": {"city": dst, "date": date_s or "", "days": days}, "purpose": "天气"},
            {"tool": "get_culture_stories", "args": {"city": dst}, "purpose": "文化"},
        ]
    elif intent == "adjust":
        if not changed:
            changed = rule_changed_fields(text)
        wm_dep = dep or working_memory.get("departure")
        wm_dst = dst or working_memory.get("destination")
        if "transport" in changed or "city" in changed:
            steps.append({"tool": "plan_transport", "args": {"from": wm_dep, "to": wm_dst, "preferSea": prefer_sea}, "purpose": "交通"})
        if any(f in changed for f in ("attraction", "food", "days", "budget", "date", "city")) or not changed:
            steps.append({"tool": "plan_itinerary", "args": {"city": wm_dst, "date": date_s or "", "days": days, "budget": budget}, "purpose": "行程"})
        if any(f in changed for f in ("budget", "days", "city", "hotel", "food")) or not changed:
            steps.append({"tool": "get_hotels", "args": {"city": wm_dst, "budget": budget, "days": days}, "purpose": "酒店"})
        if "date" in changed or "city" in changed or not changed:
            steps.append({"tool": "get_weather_advice", "args": {"city": wm_dst, "date": date_s or "", "days": days}, "purpose": "天气"})
        if "city" in changed or not changed:
            steps.append({"tool": "get_culture_stories", "args": {"city": wm_dst}, "purpose": "文化"})
    elif intent == "ask" and (dst or dep):
        city = dst or dep
        steps = [{"tool": "get_culture_stories", "args": {"city": city}, "purpose": "文化"}]

    keywords = []
    for kw in ("美食", "历史", "文化", "亲子", "自然", "海", "游轮", "高铁", "豪华", "经济"):
        if kw in text:
            keywords.append(kw)

    return {
        "rewritten_text": text,
        "keywords": keywords,
        "intent": intent,
        "params": {
            "departure": dep,
            "destination": dst,
            "date": date_s,
            "days": days,
            "budget": budget,
            "preferSea": prefer_sea,
        },
        "changed_fields": changed,
        "steps": steps,
        "source": "rule",
    }


async def plan_request(
    *,
    llm: TravelLLM,
    compressor: ContextCompressor,
    user_input: str,
    long_term_facts: list[str],
    session_digest: str,
    working_memory: dict[str, Any],
    recent_messages: list[dict[str, Any]],
    has_trip: bool,
) -> dict[str, Any]:
    """Return plan dict; always has rule fallback."""
    base_rule = rule_plan(user_input, has_trip, working_memory)
    if not llm.enabled:
        metrics.record_stage("main_plan_rule")
        return base_rule

    messages = compressor.build_messages_for_llm(
        system_prompt=PLAN_SYSTEM,
        session_digest=session_digest,
        long_term_facts=long_term_facts,
        working_memory=working_memory,
        recent_messages=recent_messages,
        user_input=build_plan_prompt(user_input, working_memory, has_trip),
    )
    # flatten for TravelLLM.complete(system,user) API: put last user as user, system as system
    system = PLAN_SYSTEM
    # inject compressed context into user prompt
    ctx_blocks = [m["content"] for m in messages if m.get("role") == "system" and m is not messages[0]]
    user_prompt = "\n\n".join(ctx_blocks + [messages[-1]["content"]])
    raw = await llm.complete(system, user_prompt, json_mode=True, temperature=0.2, max_tokens=900)
    data = extract_json(raw)
    if not data or not isinstance(data.get("params"), dict):
        metrics.record_stage("main_plan_fallback_rule")
        return base_rule

    params_llm = data.get("params") or {}
    params = dict(base_rule["params"])
    for k, v in params_llm.items():
        if v not in (None, "", []):
            params[k] = v
    # normalize
    if params.get("days"):
        try:
            params["days"] = max(1, min(5, int(params["days"])))
        except Exception:
            params["days"] = base_rule["params"]["days"]
    if params.get("budget") not in ("budget", "comfort", "luxury"):
        params["budget"] = base_rule["params"]["budget"]

    intent = data.get("intent") if data.get("intent") in ("create", "adjust", "ask", "chat") else base_rule["intent"]
    changed = data.get("changed_fields") if isinstance(data.get("changed_fields"), list) else base_rule["changed_fields"]
    steps = data.get("steps") if isinstance(data.get("steps"), list) else base_rule["steps"]
    # validate steps against known tools
    from app.tools.registry import _TOOL_INDEX  # noqa: PLC2701

    valid_steps = []
    for s in steps:
        if isinstance(s, dict) and s.get("tool") in _TOOL_INDEX:
            valid_steps.append(
                {
                    "tool": s.get("tool"),
                    "args": s.get("args") or {},
                    "purpose": s.get("purpose") or "",
                }
            )
    if intent == "create" and params.get("departure") and params.get("destination") and not valid_steps:
        valid_steps = base_rule["steps"]
    if intent == "adjust" and not changed:
        changed = base_rule["changed_fields"]

    metrics.record_stage("main_plan_llm")
    return {
        "rewritten_text": data.get("rewritten_text") or base_rule["rewritten_text"],
        "keywords": data.get("keywords") or base_rule["keywords"],
        "intent": intent,
        "params": params,
        "changed_fields": changed,
        "steps": valid_steps,
        "analysis": data.get("analysis") or "",
        "source": "llm",
        "usage": llm.last_usage,
    }


SUMMARIZE_SYSTEM = (
    "你是旅行助手表达层。基于工具真实事实摘要生成友好中文。"
    "禁止编造未提供的数据。只输出 JSON："
    '{"intro":"","transportNote":"","dayTips":[{"day":1,"tip":""}],"outfitNote":"","stories":[],"suggestions":[{"label":"","text":""}]}'
)


def build_summarize_prompt(user_input: str, fact_sheet: str) -> str:
    return f"""工具真实数据摘要：
{fact_sheet}

用户原始需求：{user_input}

请输出 JSON，字段：
- intro: 2-3句开场总结
- transportNote: 交通建议一句话
- dayTips: 最多3条每日提示
- outfitNote: 穿搭/装备补充
- stories: 0-2段文化随笔
- suggestions: 2-4条后续建议按钮 {{label,text}}
"""


def rule_summarize(user_input: str, tools_payload: dict[str, Any], params: dict[str, Any]) -> dict[str, Any]:
    dep = params.get("departure") or ""
    dst = params.get("destination") or ""
    days = params.get("days") or 3
    date_s = params.get("date") or ""
    budget = params.get("budget") or "comfort"
    transport = tools_payload.get("transport") or {}
    itinerary = tools_payload.get("itinerary") or {}
    weather = tools_payload.get("weather") or {}
    culture = tools_payload.get("culture") or {}
    hotels = tools_payload.get("hotels") or {}

    date_text = ""
    if date_s:
        try:
            d = date.fromisoformat(date_s)
            date_text = f"{d.month}月{d.day}日"
        except Exception:
            date_text = date_s
    intro = f"好的！已为你规划 {dep} → {dst} 的出行方案"
    if date_text:
        intro += f"（{date_text}出发，{days}天）"
    intro += "。"
    if transport.get("recommend"):
        intro += f"{transport['recommend']}；"
    if itinerary.get("overview"):
        intro += f"{itinerary['overview']}；"
    if weather.get("summary"):
        intro += f"{weather.get('band', {}).get('emoji', '')}{weather.get('band', {}).get('label', '')}天气，{weather.get('band', {}).get('summary', '')}；"
    if culture.get("cityName"):
        intro += f"最后，别忘了听听{culture['cityName']}的历史文化故事～"

    transport_note = transport.get("recommend") or ""
    outfit = ""
    if weather.get("band"):
        outfit = f"{weather['band'].get('label')}：{weather['band'].get('tip') or weather['band'].get('summary')}"
    day_tips = []
    for day in (itinerary.get("daily") or [])[:3]:
        day_tips.append({"day": day.get("day"), "tip": f"{day.get('theme')}，预算约 {day.get('dayCostText')}"})

    suggestions = [
        {"label": "换经济档", "text": f"把行程改成经济档，从{dep}到{dst}玩{days}天"},
        {"label": "只改日期", "text": "只把出发日期改到下周"},
        {"label": "看看美食", "text": f"介绍一下{dst}的美食文化"},
    ]
    return {
        "intro": intro,
        "transportNote": transport_note,
        "dayTips": day_tips,
        "outfitNote": outfit,
        "stories": list((culture.get("stories") or [])[:2]),
        "suggestions": suggestions,
        "source": "rule",
        "budgetTier": budget,
    }


async def summarize_result(
    *,
    llm: TravelLLM,
    compressor: ContextCompressor,
    user_input: str,
    fact_sheet: str,
    tools_payload: dict[str, Any],
    params: dict[str, Any],
    long_term_facts: list[str],
    session_digest: str,
    working_memory: dict[str, Any],
    recent_messages: list[dict[str, Any]],
) -> dict[str, Any]:
    rule = rule_summarize(user_input, tools_payload, params)
    if not llm.enabled or not fact_sheet.strip():
        metrics.record_stage("summarize_rule")
        return rule

    user_prompt = build_summarize_prompt(user_input, fact_sheet)
    # reuse compressor for context tiers (token efficiency)
    messages = compressor.build_messages_for_llm(
        system_prompt=SUMMARIZE_SYSTEM,
        session_digest=session_digest,
        long_term_facts=long_term_facts,
        working_memory=working_memory,
        recent_messages=recent_messages,
        user_input=user_prompt,
        extra_context="【工具事实摘要（唯一数据来源）】\n" + fact_sheet,
    )
    system = SUMMARIZE_SYSTEM
    ctx = [m["content"] for m in messages if m.get("role") == "system" and m["content"] != system]
    prompt = "\n\n".join(ctx + [messages[-1]["content"]])
    raw = await llm.complete(system, prompt, json_mode=True, temperature=0.4, max_tokens=900)
    data = extract_json(raw)
    if not data:
        metrics.record_stage("summarize_fallback_rule")
        return rule
    out = {
        "intro": data.get("intro") or rule["intro"],
        "transportNote": data.get("transportNote") or rule["transportNote"],
        "dayTips": data.get("dayTips") if isinstance(data.get("dayTips"), list) else rule["dayTips"],
        "outfitNote": data.get("outfitNote") or rule["outfitNote"],
        "stories": data.get("stories") if isinstance(data.get("stories"), list) else rule["stories"],
        "suggestions": data.get("suggestions") if isinstance(data.get("suggestions"), list) and data.get("suggestions") else rule["suggestions"],
        "source": "llm",
        "usage": llm.last_usage,
    }
    # never let LLM invent suggestions that are empty dicts
    out["suggestions"] = [
        s for s in out["suggestions"] if isinstance(s, dict) and s.get("text")
    ] or rule["suggestions"]
    metrics.record_stage("summarize_llm")
    return out


def local_adjust_result(
    base_tools: dict[str, Any],
    params: dict[str, Any],
    changed_fields: list[str],
) -> dict[str, Any] | None:
    """Token-cheap adjust: recompute only affected modules from deterministic tools."""
    if not changed_fields:
        return None
    payload = dict(base_tools or {})
    notes = []
    try:
        if any(f in changed_fields for f in ("days", "budget", "date", "attraction", "food", "city", "hotel")):
            from app.tools.itinerary import build_itinerary
            from app.tools.hotels import get_hotels

            city = params.get("destination") or (payload.get("itinerary") or {}).get("city")
            payload["itinerary"] = build_itinerary(
                city or "",
                params.get("date") or "",
                int(params.get("days") or 3),
                str(params.get("budget") or "comfort"),
            )
            notes.append("已本地重算行程")
            hotel_res = get_hotels(
                {
                    "city": city or "",
                    "budget": params.get("budget") or "comfort",
                    "days": params.get("days") or 3,
                }
            )
            if hotel_res.get("ok"):
                payload["hotels"] = hotel_res["data"]
                if payload.get("itinerary"):
                    payload["itinerary"]["hotel_options"] = hotel_res["data"].get("hotel_options") or payload["itinerary"].get("hotel_options")
                notes.append("已本地重算酒店")
        if any(f in changed_fields for f in ("date", "days", "city")):
            from app.tools.weather import build_weather

            city = params.get("destination") or (payload.get("weather") or {}).get("cityName")
            payload["weather"] = build_weather(
                city or "",
                params.get("date") or "",
                int(params.get("days") or 3),
            )
            notes.append("已本地重算天气")
        if any(f in changed_fields for f in ("transport", "city")):
            from app.tools.transport import plan_routes

            dep = params.get("departure")
            dst = params.get("destination")
            if dep and dst:
                payload["transport"] = plan_routes(dep, dst, 5, bool(params.get("preferSea")))
                notes.append("已本地重算交通")
        if "city" in changed_fields:
            from app.tools.culture import build_culture

            dst = params.get("destination")
            if dst:
                payload["culture"] = build_culture(dst)
                notes.append("已本地重算文化")
    except Exception:
        return None
    payload["_local_notes"] = notes
    metrics.record_local_adjust()
    return payload
