"""LangGraph multi-agent travel orchestration with context/memory optimization."""

from __future__ import annotations

import hashlib
import json
import time
from datetime import date, timedelta
from typing import Any

from langgraph.graph import END, START, StateGraph

from app.agent.agents.main_agent import (
    local_adjust_result,
    plan_request,
    rule_summarize,
    summarize_result,
)
from app.agent.state import TravelState
from app.config import Settings, get_settings
from app.db import Database
from app.llm import TravelLLM
from app.memory.compressor import ContextCompressor, fact_sheet_truncate
from app.memory.store import MemoryStore
from app.observability.metrics import metrics
from app.services.dynamic_city import enhance_profile_note, ensure_city_profile, parse_intent_llm
from app.tools.registry import call_tool, execute_steps

# Agents that emit SSE-like stage events
def _emit(data: dict[str, Any]) -> None:
    try:
        from langgraph.config import get_stream_writer

        get_stream_writer()(data)
    except Exception:
        pass


def _stage(stage: str, label: str, status: str) -> None:
    _emit({"type": "stage", "stage": stage, "label": label, "status": status})


def _plan_cache_key(params: dict[str, Any]) -> str:
    raw = "|".join(
        [
            str(params.get("departure") or ""),
            str(params.get("destination") or ""),
            str(params.get("date") or ""),
            str(params.get("days") or ""),
            str(params.get("budget") or ""),
            "sea" if params.get("preferSea") else "",
        ]
    )
    return hashlib.md5(raw.encode("utf-8")).hexdigest()


def _local_only_changed(changed: list[str]) -> bool:
    allowed = {"date", "days", "budget", "food", "attraction", "transport"}
    return bool(changed) and all(c in allowed for c in changed)


def _specialist_nodes(changed: list[str]) -> list[str]:
    """Map changed_fields -> specialist tool groups (token-efficient fan-out)."""
    if not changed:
        return ["transport", "itinerary", "weather", "culture"]
    nodes = []
    if "city" in changed or "transport" in changed:
        nodes.append("transport")
    if any(f in changed for f in ("city", "days", "budget", "food", "attraction", "date")):
        nodes.append("itinerary")
    if any(f in changed for f in ("city", "date", "days")):
        nodes.append("weather")
    if "city" in changed:
        nodes.append("culture")
    return nodes or ["itinerary"]


def _build_default_suggestions(params: dict[str, Any]) -> list[dict[str, str]]:
    dep = params.get("departure") or "出发地"
    dst = params.get("destination") or "目的地"
    days = params.get("days") or 3
    return [
        {"label": "改到下周", "text": f"从{dep}到{dst}，改到下周出发，玩{days}天"},
        {"label": "经济档", "text": f"从{dep}到{dst}玩{days}天，经济出行"},
        {"label": "当地文化", "text": f"介绍一下{dst}的历史文化故事"},
        {"label": "少换乘", "text": f"从{dep}到{dst}，尽量少换乘"},
    ]


def _compose_full_reply(
    intro: str,
    transport: dict[str, Any] | None,
    itinerary: dict[str, Any] | None,
    weather: dict[str, Any] | None,
    culture: dict[str, Any] | None,
    hotels: dict[str, Any] | None,
    summary: dict[str, Any] | None = None,
) -> str:
    """对话消息内完整展示：总览 + 交通 + 行程 + 酒店 + 天气 + 文化。"""
    parts: list[str] = [intro or "行程已生成。"]
    summary = summary or {}
    if summary.get("transportNote"):
        parts.append(f"交通建议：{summary['transportNote']}")

    if transport and transport.get("routes"):
        parts.append("\n【交通方案】")
        for i, r in enumerate(transport["routes"][:4], 1):
            legs = " → ".join(
                f"{leg.get('modeName','')}{leg.get('name') or ''}" for leg in (r.get("legs") or [])[:3]
            )
            parts.append(f"{i}. {r.get('title')}｜{r.get('timeText')}｜{r.get('costText')}｜换乘{r.get('transfers')}｜{legs}")
        if transport.get("recommend"):
            parts.append(f"推荐：{transport['recommend']}")

    if itinerary:
        parts.append("\n【行程规划】")
        parts.append(itinerary.get("overview") or "")
        hotel = itinerary.get("hotels") or {}
        if hotel.get("name"):
            parts.append(
                f"酒店：{hotel.get('name')}（{hotel.get('area') or ''}{hotel.get('stars') or ''}星 · "
                f"{hotel.get('room_type') or '标准间'}）· ¥{hotel.get('price')}/晚 × {hotel.get('nights')}晚 = ¥{hotel.get('total')}"
            )
        budget = itinerary.get("budget") or {}
        if budget.get("totalText"):
            parts.append(f"预算合计：{budget['totalText']}（酒店¥{budget.get('hotel')} + 其他¥{budget.get('tickets_food_transport')}）")
        for day in itinerary.get("daily") or []:
            lines = []
            for e in day.get("entries") or []:
                lines.append(f"{e.get('time')} {e.get('emoji','')}{e.get('title')}({e.get('costText','')})")
            parts.append(f"D{day.get('day')} {day.get('dateText')} · {day.get('theme')} · {day.get('dayCostText')}")
            parts.append("  " + " ｜ ".join(lines))
            if day.get("transportTip"):
                parts.append(f"  {day['transportTip']}")

    # 酒店三档目录
    options = (hotels or {}).get("hotel_options") or itinerary.get("hotel_options") if itinerary else (hotels or {}).get("hotel_options")
    if not options and itinerary:
        options = itinerary.get("hotel_options") or []
    if options:
        parts.append("\n【酒店信息】")
        for opt in options:
            total = opt.get("total_estimated")
            nights = opt.get("nights") or (itinerary.get("hotels", {}).get("nights") if itinerary else None)
            total_txt = f"· {nights}晚约¥{total}" if total is not None else ""
            parts.append(
                f"- [{opt.get('tierLabel') or opt.get('tier')}] {opt.get('name')}｜"
                f"{opt.get('area') or ''}{opt.get('stars') or ''}星｜{opt.get('room_type') or ''}｜"
                f"¥{opt.get('price')}/晚{total_txt}｜{opt.get('desc') or ''}"
            )

    if weather:
        parts.append("\n【天气穿搭】")
        band = weather.get("band") or {}
        parts.append(weather.get("summary") or "")
        if band:
            parts.append(f"穿搭档位：{band.get('emoji','')}{band.get('label')} — {band.get('summary')}")
            for o in (band.get("outfits") or [])[:4]:
                parts.append(f"  · {o}")
            if band.get("tip"):
                parts.append(f"  提示：{band['tip']}")
        for g in (weather.get("gear") or [])[:5]:
            if isinstance(g, dict):
                parts.append(f"装备：{g.get('emoji','')}{g.get('item')}（{g.get('why','')}）")
            else:
                parts.append(f"装备：{g}")

    if culture:
        parts.append("\n【历史文化】")
        if culture.get("narrative"):
            parts.append(culture["narrative"])
        elif culture.get("history"):
            parts.append(culture["history"])
        for s in (culture.get("stories") or [])[:2]:
            parts.append(f"· {s}")
        for a in (culture.get("topAttractions") or [])[:3]:
            story = (a.get("story") or "")[:80]
            parts.append(f"· {a.get('name')}：{story}")
        if culture.get("figures"):
            parts.append("相关人物：" + "、".join(culture["figures"][:5]))
        if culture.get("customs"):
            parts.append(f"民俗：{culture['customs']}")

    if summary.get("outfitNote"):
        parts.append(f"\n穿搭补充：{summary['outfitNote']}")
    day_tips = summary.get("dayTips") or []
    if day_tips:
        tips = "；".join(f"D{t.get('day')}:{t.get('tip')}" for t in day_tips[:3] if isinstance(t, dict))
        if tips:
            parts.append(f"每日提示：{tips}")
    stories = summary.get("stories") or []
    if stories:
        parts.append("旅行随笔：" + "；".join(str(s) for s in stories[:2]))

    return "\n".join(p for p in parts if p is not None and str(p).strip() != "")


async def run_travel_agent(
    *,
    user_input: str,
    session_id: str = "",
    user_id: str = "anonymous",
    db: Database,
    llm_overrides: dict[str, Any] | None = None,
    force_replan: bool = False,
    settings: Settings | None = None,
) -> dict[str, Any]:
    """High-level entry used by API. Builds LangGraph and invokes once."""
    settings = settings or get_settings()
    started = time.time()
    metrics.record_request()

    llm = TravelLLM(settings, llm_overrides or {})
    memory = MemoryStore(db, settings)
    compressor = ContextCompressor(settings)

    # ---- short-term load + history compression ----
    loaded = memory.load_session(session_id, user_id)
    sid = loaded["session_id"]
    messages = loaded["messages"]
    digest = loaded["digest"]
    working_memory = dict(loaded["working_memory"] or {})

    # compress before this turn (Claude Code style)
    messages, digest, compress_meta = compressor.compress_history_if_needed(messages, digest)
    if compress_meta.get("compressed"):
        memory.update_digest(sid, digest)

    # long-term recall
    facts = memory.recall(user_id, user_input, settings.memory_recall_top_k)

    # persist user turn
    memory.save_user_turn(sid, user_input)
    has_trip = bool(working_memory.get("destination")) or bool(db.latest_trip(sid))

    # ---- main plan (LLM + rules, compressed context) ----
    plan = await plan_request(
        llm=llm,
        compressor=compressor,
        user_input=user_input,
        long_term_facts=facts,
        session_digest=digest,
        working_memory=working_memory,
        recent_messages=messages,
        has_trip=has_trip,
    )
    _stage("main_parse", "任务规划", "done")

    intent = plan.get("intent") or "chat"
    params = dict(plan.get("params") or {})
    # fill defaults for create
    if intent == "create":
        params.setdefault("date", (date.today() + timedelta(days=7)).isoformat())
        params.setdefault("days", 3)
        params.setdefault("budget", "comfort")
        # if missing cities, try LLM intent parse
        if not params.get("departure") or not params.get("destination"):
            extra = await parse_intent_llm(user_input, llm)
            for k, v in extra.items():
                if v and not params.get(k):
                    params[k] = v

    changed = plan.get("changed_fields") or []
    steps = list(plan.get("steps") or [])
    prefer_sea = bool(params.get("preferSea"))
    notes = list(plan.get("keywords") and [] or [])

    usage_acc = {
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
        "llm_calls": 0,
    }

    def _acc_usage() -> None:
        u = llm.last_usage or {}
        usage_acc["prompt_tokens"] += int(u.get("prompt_tokens") or 0)
        usage_acc["completion_tokens"] += int(u.get("completion_tokens") or 0)
        usage_acc["total_tokens"] += int(u.get("total_tokens") or 0)
        if llm.last_mode == "llm":
            usage_acc["llm_calls"] += 1

    _acc_usage()

    agent_trace: list[dict[str, Any]] = [
        {
            "stage": "plan",
            "label": "任务规划",
            "intent": intent,
            "params": params,
            "changed_fields": changed,
            "steps": [{"tool": s.get("tool"), "purpose": s.get("purpose")} for s in steps],
            "source": plan.get("source"),
            "compress": compress_meta,
            "memory_facts": facts[:3],
        }
    ]

    # ---- chat / ask light path ----
    response = ""
    transport = itinerary = weather = culture = None
    hotels_payload = None
    suggestions = _build_default_suggestions(params)
    mode = "rule"
    tool_results: list[dict[str, Any]] = []
    fact_sheet = ""
    quality_ok = True
    retry_count = 0
    cached_plan = False

    cache_key = ""
    if intent == "create" and params.get("departure") and params.get("destination"):
        cache_key = _plan_cache_key(params)
        if not force_replan:
            cached = db.get_plan_cache(cache_key)
            if cached:
                cached_plan = True
                metrics.record_plan_cache_hit()
                transport = cached.get("transport")
                itinerary = cached.get("itinerary")
                weather = cached.get("weather")
                culture = cached.get("culture")
                hotels_payload = cached.get("hotels")
                mode = cached.get("mode") or "rule"
                summary = cached.get("summary") or rule_summarize(user_input, cached, params)
                response = _compose_full_reply(
                    summary.get("intro") or "已复用缓存行程。",
                    transport, itinerary, weather, culture, hotels_payload,
                )
                suggestions = summary.get("suggestions") or suggestions
                agent_trace.append(
                    {
                        "stage": "cache",
                        "label": "计划缓存命中",
                        "cache_key": cache_key,
                        "note": "相同参数直接复用，零工具/零LLM",
                    }
                )
                _stage("cache", "计划缓存", "done")

    if intent in ("ask", "chat") and not cached_plan:
        _stage("light_reply", "轻量回复", "start")
        # light path: no specialists, memory-aware completion
        light_user = user_input
        if working_memory.get("destination"):
            light_user = f"{user_input}\n（当前行程：{working_memory.get('departure')}→{working_memory.get('destination')}，{working_memory.get('days')}天）"
        # ask may still want culture if city present
        city = params.get("destination") or working_memory.get("destination")
        if intent == "ask" and city:
            cr = call_tool("get_culture_stories", {"city": city})
            tool_results.append(cr)
            if cr.get("ok"):
                culture = cr["data"]
            steps = [{"tool": "get_culture_stories", "args": {"city": city}, "purpose": "文化"}]

        if llm.enabled:
            ctx = compressor.build_messages_for_llm(
                system_prompt="你是旅行助手，简短、准确、友好地回答。不要编造票价/车次。",
                session_digest=digest,
                long_term_facts=facts,
                working_memory=working_memory,
                recent_messages=messages,
                user_input=light_user,
            )
            system = "你是旅行助手，简短、准确、友好地回答。不要编造票价/车次。"
            extra = [m["content"] for m in ctx if m.get("role") == "system" and m["content"] != system]
            prompt = "\n\n".join(extra + [light_user])
            response = await llm.complete(system, prompt, temperature=0.5, max_tokens=500)
            _acc_usage()
            mode = "llm"
        else:
            if culture:
                response = (
                    f"{culture.get('narrative') or culture.get('history') or ''}\n"
                    f"代表故事：{'；'.join((culture.get('stories') or [])[:2])}"
                ).strip()
                mode = "rule"
            else:
                response = (
                    "我可以帮你规划交通路线、逐日行程、天气穿搭和历史文化。"
                    "试试：从北京到杭州，下周出发，玩3天。"
                )
                mode = "rule"
        _stage("light_reply", "轻量回复", "done")
        agent_trace.append({"stage": "light_reply", "label": "轻量回复", "mode": mode, "llm_enabled": llm.enabled})

    # ---- create / adjust specialists via LangGraph-shaped pipeline ----
    elif not cached_plan:
        # dynamic city ensure
        if params.get("departure"):
            dep_city = await ensure_city_profile(str(params["departure"]), llm)
            params["departure"] = dep_city.get("name") or params["departure"]
            note = enhance_profile_note(dep_city)
            if note:
                notes.append(note)
        if params.get("destination"):
            dst_city = await ensure_city_profile(str(params["destination"]), llm)
            params["destination"] = dst_city.get("name") or params["destination"]
            note = enhance_profile_note(dst_city)
            if note:
                notes.append(note)
        _acc_usage()

        # local adjust short-circuit (token saver)
        working_prev = working_memory
        plan_prev = working_prev.get("plan") or {}
        base_tools = {
            "transport": plan_prev.get("transport") or working_prev.get("transport"),
            "itinerary": plan_prev.get("itinerary") or working_prev.get("itinerary"),
            "weather": plan_prev.get("weather") or working_prev.get("weather"),
            "culture": plan_prev.get("culture") or working_prev.get("culture"),
            "hotels": plan_prev.get("hotels") or working_prev.get("hotels"),
        }
        if (
            intent == "adjust"
            and _local_only_changed(changed)
            and any(base_tools.values())
            and all(base_tools.get(k) for k in _specialist_nodes(changed) if k in base_tools)
        ):
            local = local_adjust_result(base_tools, params, changed)
            if local:
                transport = local.get("transport")
                itinerary = local.get("itinerary")
                weather = local.get("weather")
                culture = local.get("culture")
                hotels_payload = local.get("hotels") or base_tools.get("hotels")
                if itinerary and not itinerary.get("hotel_options") and hotels_payload:
                    itinerary = dict(itinerary)
                    itinerary["hotel_options"] = hotels_payload.get("hotel_options") or []
                notes.extend(local.get("_local_notes") or [])
                summary = rule_summarize(user_input, {**local, "hotels": hotels_payload}, params)
                if llm.enabled:
                    fact_sheet = _build_fact_sheet_from_payload({**local, "hotels": hotels_payload})
                    summary = await summarize_result(
                        llm=llm,
                        compressor=compressor,
                        user_input=user_input,
                        fact_sheet=fact_sheet,
                        tools_payload={**local, "hotels": hotels_payload},
                        params=params,
                        long_term_facts=facts,
                        session_digest=digest,
                        working_memory=working_memory,
                        recent_messages=messages,
                    )
                    _acc_usage()
                    mode = "llm"
                else:
                    mode = "rule"
                response = _compose_full_reply(
                    summary.get("intro") or "已按调整字段局部更新行程。",
                    transport,
                    itinerary,
                    weather,
                    culture,
                    hotels_payload,
                    summary=summary,
                )
                if notes:
                    response += "\n" + "；".join(notes)
                suggestions = summary.get("suggestions") or suggestions
                agent_trace.append(
                    {
                        "stage": "local_adjust",
                        "label": "局部调整",
                        "changed_fields": changed,
                        "notes": notes,
                    }
                )
                _stage("local_adjust", "局部调整", "done")

        if response == "" and intent in ("create", "adjust"):
            # Build/repair steps if adjust needs more than local
            if intent == "adjust" and not steps:
                nodes = _specialist_nodes(changed)
                steps = []
                if "transport" in nodes:
                    steps.append({"tool": "plan_transport", "args": {"from": params.get("departure"), "to": params.get("destination"), "preferSea": prefer_sea}, "purpose": "交通"})
                if "itinerary" in nodes:
                    steps.append({"tool": "plan_itinerary", "args": {"city": params.get("destination"), "date": params.get("date"), "days": params.get("days"), "budget": params.get("budget")}, "purpose": "行程"})
                if "itinerary" in nodes or "budget" in changed:
                    steps.append({"tool": "get_hotels", "args": {"city": params.get("destination"), "budget": params.get("budget"), "days": params.get("days")}, "purpose": "酒店"})
                if "weather" in nodes:
                    steps.append({"tool": "get_weather_advice", "args": {"city": params.get("destination"), "date": params.get("date"), "days": params.get("days")}, "purpose": "天气"})
                if "culture" in nodes:
                    steps.append({"tool": "get_culture_stories", "args": {"city": params.get("destination")}, "purpose": "文化"})

            # map create steps to specialists
            nodes = []
            for s in steps:
                t = s.get("tool")
                if t == "plan_transport":
                    nodes.append("transport")
                elif t == "plan_itinerary":
                    nodes.append("itinerary")
                elif t == "get_hotels":
                    nodes.append("hotels")
                elif t == "get_weather_advice":
                    nodes.append("weather")
                elif t == "get_culture_stories":
                    nodes.append("culture")
            if intent == "create" and not nodes:
                nodes = ["transport", "itinerary", "hotels", "weather", "culture"]
                steps = [
                    {"tool": "plan_transport", "args": {"from": params.get("departure"), "to": params.get("destination"), "preferSea": prefer_sea}, "purpose": "交通"},
                    {"tool": "plan_itinerary", "args": {"city": params.get("destination"), "date": params.get("date"), "days": params.get("days"), "budget": params.get("budget")}, "purpose": "行程"},
                    {"tool": "get_hotels", "args": {"city": params.get("destination"), "budget": params.get("budget"), "days": params.get("days")}, "purpose": "酒店"},
                    {"tool": "get_weather_advice", "args": {"city": params.get("destination"), "date": params.get("date"), "days": params.get("days")}, "purpose": "天气"},
                    {"tool": "get_culture_stories", "args": {"city": params.get("destination")}, "purpose": "文化"},
                ]

            # execute only selected steps (efficient conversation mode)
            filtered_steps = []
            for s in steps:
                tool = s.get("tool")
                if tool == "plan_transport" and "transport" not in nodes and intent == "adjust":
                    continue
                filtered_steps.append(s)
            steps = filtered_steps or steps

            _stage("dispatch", "工具执行", "start")
            tool_results = execute_steps(steps)
            for r in tool_results:
                name = r.get("tool")
                data = r.get("data") if r.get("ok") else None
                if name == "plan_transport":
                    transport = data
                elif name == "plan_itinerary":
                    itinerary = data
                elif name == "get_weather_advice":
                    weather = data
                elif name == "get_culture_stories":
                    culture = data
                elif name == "get_hotels":
                    hotels_payload = data
                agent_trace.append(
                    {
                        "stage": "tool",
                        "label": name,
                        "ok": r.get("ok", False),
                        "error": r.get("error"),
                    }
                )
            _stage("dispatch", "工具执行", "done")

            tools_payload = {
                "transport": transport,
                "itinerary": itinerary,
                "weather": weather,
                "culture": culture,
                "hotels": hotels_payload,
            }
            fact_sheet = _build_fact_sheet(tool_results, settings.fact_sheet_max_chars)

            # reflection-lite: validate itinerary
            quality_ok, q_issues = _reflect(itinerary, params)
            agent_trace.append(
                {
                    "stage": "reflect",
                    "label": "反思校验",
                    "ok": quality_ok,
                    "issues": q_issues,
                }
            )
            _stage("reflect", "反思校验", "done")

            # one retry synthesis with feedback if quality failed
            summary = await summarize_result(
                llm=llm,
                compressor=compressor,
                user_input=user_input,
                fact_sheet=fact_sheet,
                tools_payload=tools_payload,
                params=params,
                long_term_facts=facts,
                session_digest=digest,
                working_memory=working_memory,
                recent_messages=messages,
            )
            _acc_usage()
            mode = "llm" if summary.get("source") == "llm" else "rule"
            response = _compose_full_reply(
                summary.get("intro") or "行程已生成。",
                transport,
                itinerary,
                weather,
                culture,
                hotels_payload,
                summary=summary,
            )
            if notes:
                response += "\n备注：" + "；".join(notes)
            suggestions = summary.get("suggestions") or suggestions
            agent_trace.append(
                {
                    "stage": "synthesis",
                    "label": "综合生成",
                    "mode": mode,
                    "fact_sheet_chars": len(fact_sheet),
                    "tools_used": [s.get("tool") for s in steps],
                    "changed_fields": changed,
                    "quality_ok": quality_ok,
                }
            )
            _stage("synthesis", "综合生成", "done")

            if intent == "create" and cache_key and itinerary:
                db.set_plan_cache(
                    cache_key,
                    {
                        "transport": transport,
                        "itinerary": itinerary,
                        "weather": weather,
                        "culture": culture,
                        "hotels": hotels_payload,
                        "mode": mode,
                        "summary": summary,
                    },
                )

    # ---- finish: persist memory + trip + run ----
    duration_ms = int((time.time() - started) * 1000)
    dest = params.get("destination") or working_memory.get("destination") or ""
    dep = params.get("departure") or working_memory.get("departure") or ""
    days = int(params.get("days") or working_memory.get("days") or 3)
    title = f"{dep}→{dest} · {days}天" if dep and dest else "旅行会话"

    working_memory.update(
        {
            "intent": intent,
            "departure": dep,
            "destination": dest,
            "date": params.get("date") or working_memory.get("date"),
            "days": days,
            "budget": params.get("budget") or working_memory.get("budget"),
            "mode": mode,
            "preferSea": prefer_sea,
            "last_result_keys": [
                k
                for k, v in {
                    "transport": transport,
                    "itinerary": itinerary,
                    "weather": weather,
                    "culture": culture,
                    "hotels": hotels_payload,
                }.items()
                if v
            ],
            "plan": {
                "transport": transport,
                "itinerary": itinerary,
                "weather": weather,
                "culture": culture,
                "hotels": hotels_payload,
            },
        }
    )
    memory.update_working_memory(sid, working_memory)
    memory.learn_from_text(user_id, sid, user_input)
    if dep and dest and itinerary:
        memory.remember_trip_summary(user_id, sid, dep, dest, days)
    # update session digest with this turn summary
    turn_digest = f"最近：{user_input[:40]}… → {intent}/{mode}"
    new_digest = (digest + " || " + turn_digest) if digest else turn_digest
    if len(new_digest) > 900:
        new_digest = new_digest[-900:]
    memory.update_digest(sid, new_digest)
    db.update_session(sid, title=title)

    payload = {
        "transport": transport,
        "itinerary": itinerary,
        "weather": weather,
        "culture": culture,
        "hotels": hotels_payload,
        "response": response,
        "params": params,
        "suggestions": suggestions,
        "mode": mode,
        "intent": intent,
    }
    trip_id = ""
    if itinerary or transport:
        trip_id = db.save_trip(sid, user_id, title, dep, dest, params, payload)

    memory.save_assistant_turn(
        sid,
        response,
        meta={
            "intent": intent,
            "mode": mode,
            "params": params,
            "usage": usage_acc,
            "payload": {
                "transport": transport,
                "itinerary": itinerary,
                "weather": weather,
                "culture": culture,
                "hotels": hotels_payload,
                "suggestions": suggestions,
            },
        },
    )
    db.record_run(
        sid,
        intent,
        mode,
        "ok",
        usage_acc["prompt_tokens"],
        usage_acc["completion_tokens"],
        duration_ms,
        agent_trace,
    )
    metrics.record_success(duration_ms)

    parsed_view = {
        "raw": user_input,
        "departure": {"name": dep} if dep else None,
        "destination": {"name": dest} if dest else None,
        "date": params.get("date"),
        "days": days,
        "budget": params.get("budget"),
        "notes": notes,
        "preferSea": prefer_sea,
    }

    share_url = f"/share/{sid}" if sid else ""
    panel = memory.panel(user_id, sid)
    return {
        "ok": True,
        "mode": mode,
        "session_id": sid,
        "trip_id": trip_id,
        "share_url": share_url,
        "intent": intent,
        "parsed": parsed_view,
        "intro": response,
        "transport": transport,
        "itinerary": itinerary,
        "weather": weather,
        "culture": culture,
        "hotels": hotels_payload,
        "suggestions": suggestions,
        "agent_trace": agent_trace,
        "memory": {
            "digest": new_digest,
            "working_memory": working_memory,
            "long_term": panel.get("long_term") or [],
            "compress": compress_meta,
            "facts_used": facts,
        },
        "usage": {
            **usage_acc,
            "duration_ms": duration_ms,
            "llm_mode": llm.last_mode,
            "context_budget": settings.context_token_budget,
            "compress_events": metrics.compress_events,
            "tokens_saved_estimate": metrics.tokens_saved_estimate,
        },
        "notes": notes,
        "quality_ok": quality_ok,
        "cached_plan": cached_plan,
        "error": "",
    }


def _build_fact_sheet(tool_results: list[dict[str, Any]], max_chars: int) -> str:
    return fact_sheet_truncate(tool_results, max_chars=max_chars)


def _build_fact_sheet_from_payload(payload: dict[str, Any]) -> str:
    fake = []
    for tool, key in (
        ("plan_transport", "transport"),
        ("plan_itinerary", "itinerary"),
        ("get_weather_advice", "weather"),
        ("get_culture_stories", "culture"),
    ):
        if payload.get(key):
            fake.append({"ok": True, "tool": tool, "data": payload[key]})
    return fact_sheet_truncate(fake, max_chars=1800)


def _reflect(itinerary: dict[str, Any] | None, params: dict[str, Any]) -> tuple[bool, list[str]]:
    issues: list[str] = []
    if not itinerary:
        return True, issues
    daily = itinerary.get("daily") or []
    budget = itinerary.get("budget") or {}
    if budget.get("within_budget") is False:
        issues.append("预算超出当前档位")
    if not daily:
        issues.append("行程天数为空")
    names = []
    for day in daily:
        for e in day.get("entries") or []:
            if e.get("type") == "attraction" and e.get("title"):
                names.append(e["title"])
    if len(names) != len(set(names)):
        issues.append("存在重复景点")
    return len(issues) == 0, issues


# --------- Optional compiled LangGraph factory (for SSE / advanced) ---------


def create_travel_graph(db: Database, settings: Settings | None = None):
    """Compile a LangGraph StateGraph mirroring run_travel_agent stages."""
    settings = settings or get_settings()

    async def load_context(state: TravelState) -> dict[str, Any]:
        memory = MemoryStore(db, settings)
        compressor = ContextCompressor(settings)
        loaded = memory.load_session(state.get("session_id") or "", state.get("user_id") or "anonymous")
        messages, digest, compress_meta = compressor.compress_history_if_needed(
            loaded["messages"], loaded["digest"]
        )
        facts = memory.recall(state.get("user_id") or "anonymous", state.get("user_input") or "")
        return {
            "session_id": loaded["session_id"],
            "recent_messages": messages,
            "session_digest": digest,
            "working_memory": loaded["working_memory"] or {},
            "long_term_facts": facts,
            "agent_trace": [{"stage": "load_context", "compress": compress_meta, "facts": facts[:3]}],
        }

    async def main_parse(state: TravelState) -> dict[str, Any]:
        llm = TravelLLM(settings, state.get("llm_overrides") or {})
        compressor = ContextCompressor(settings)
        plan = await plan_request(
            llm=llm,
            compressor=compressor,
            user_input=state.get("user_input") or "",
            long_term_facts=state.get("long_term_facts") or [],
            session_digest=state.get("session_digest") or "",
            working_memory=state.get("working_memory") or {},
            recent_messages=state.get("recent_messages") or [],
            has_trip=bool((state.get("working_memory") or {}).get("destination")),
        )
        return {
            "intent": plan.get("intent"),
            "params": plan.get("params") or {},
            "changed_fields": plan.get("changed_fields") or [],
            "tool_steps": plan.get("steps") or [],
            "agent_trace": [{"stage": "main_parse", "plan": {k: plan.get(k) for k in ("intent", "source", "changed_fields")}}],
        }

    async def execute_tools(state: TravelState) -> dict[str, Any]:
        steps = state.get("tool_steps") or []
        results = execute_steps(steps)
        transport = itinerary = weather = culture = None
        for r in results:
            if not r.get("ok"):
                continue
            data = r.get("data")
            if r.get("tool") == "plan_transport":
                transport = data
            elif r.get("tool") == "plan_itinerary":
                itinerary = data
            elif r.get("tool") == "get_weather_advice":
                weather = data
            elif r.get("tool") == "get_culture_stories":
                culture = data
        return {
            "tool_results": results,
            "transport": transport,
            "itinerary": itinerary,
            "weather": weather,
            "culture": culture,
            "fact_sheet": fact_sheet_truncate(results, settings.fact_sheet_max_chars),
            "agent_trace": [{"stage": "execute_tools", "tools": [r.get("tool") for r in results]}],
        }

    async def synthesize(state: TravelState) -> dict[str, Any]:
        llm = TravelLLM(settings, state.get("llm_overrides") or {})
        compressor = ContextCompressor(settings)
        params = state.get("params") or {}
        tools_payload = {
            "transport": state.get("transport"),
            "itinerary": state.get("itinerary"),
            "weather": state.get("weather"),
            "culture": state.get("culture"),
        }
        summary = await summarize_result(
            llm=llm,
            compressor=compressor,
            user_input=state.get("user_input") or "",
            fact_sheet=state.get("fact_sheet") or "",
            tools_payload=tools_payload,
            params=params,
            long_term_facts=state.get("long_term_facts") or [],
            session_digest=state.get("session_digest") or "",
            working_memory=state.get("working_memory") or {},
            recent_messages=state.get("recent_messages") or [],
        )
        response = summary.get("intro") or "行程已生成。"
        return {
            "response": response,
            "mode": "llm" if summary.get("source") == "llm" else "rule",
            "suggestions": summary.get("suggestions") or _build_default_suggestions(params),
            "agent_trace": [{"stage": "synthesize", "source": summary.get("source")}],
        }

    def router(state: TravelState) -> str:
        if state.get("intent") in ("ask", "chat"):
            return "light"
        return "tools"

    async def light_reply(state: TravelState) -> dict[str, Any]:
        return {
            "response": "我可以帮你规划交通、行程、天气与文化。试试完整出行需求。",
            "mode": "rule",
            "suggestions": _build_default_suggestions(state.get("params") or {}),
            "agent_trace": [{"stage": "light_reply"}],
        }

    workflow = StateGraph(TravelState)
    workflow.add_node("load_context", load_context)
    workflow.add_node("main_parse", main_parse)
    workflow.add_node("execute_tools", execute_tools)
    workflow.add_node("synthesize", synthesize)
    workflow.add_node("light_reply", light_reply)
    workflow.add_edge(START, "load_context")
    workflow.add_edge("load_context", "main_parse")
    workflow.add_conditional_edges(
        "main_parse",
        router,
        {"tools": "execute_tools", "light": "light_reply"},
    )
    workflow.add_edge("execute_tools", "synthesize")
    workflow.add_edge("synthesize", END)
    workflow.add_edge("light_reply", END)
    return workflow.compile()
