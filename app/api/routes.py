"""HTTP API routes."""

from __future__ import annotations

import time
from collections import deque
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from app.agent.graph import run_travel_agent
from app.config import get_settings
from app.db import Database
from app.llm import TravelLLM
from app.memory.compressor import ContextCompressor
from app.memory.store import MemoryStore
from app.observability.metrics import metrics
from app.schemas import ChatRequest, ConfigResponse
from app.data.cities import all_cities, city_brief
from app.tools.registry import TOOLS, call_tool

router = APIRouter()
_rate_buckets: dict[str, deque[float]] = {}


def _rate_limit(key: str) -> None:
    settings = get_settings()
    now = time.time()
    bucket = _rate_buckets.setdefault(key, deque())
    while bucket and bucket[0] < now - 60:
        bucket.popleft()
    if len(bucket) >= settings.rate_limit_per_minute:
        raise HTTPException(status_code=429, detail="请求过于频繁，请稍后再试")
    bucket.append(now)


def _db(request: Request) -> Database:
    return request.app.state.db


@router.get("/health")
async def health() -> dict[str, Any]:
    return {"ok": True, "name": get_settings().app_name, "version": "2.0.0"}


@router.get("/config", response_model=ConfigResponse)
async def get_config() -> ConfigResponse:
    settings = get_settings()
    probe = TravelLLM(settings)
    return ConfigResponse(
        llm={
            "enabled": probe.enabled,
            "baseURL": settings.openai_base_url if probe.enabled else "",
            "model": settings.model_name if probe.enabled else "",
            "mode": "llm" if probe.enabled else "rule",
            "note": (
                f"已启用 LLM（{settings.model_name}）"
                if probe.enabled
                else "未配置 LLM，当前使用规则引擎 + 确定性工具；可在设置中配置 OpenAI 兼容接口"
            ),
        },
        memory={
            "context_token_budget": settings.context_token_budget,
            "recent_turns_keep": settings.recent_turns_keep,
            "history_compress_at": settings.history_compress_at,
            "memory_recall_top_k": settings.memory_recall_top_k,
            "max_long_term_memories": settings.max_long_term_memories,
        },
        tokens=metrics.snapshot(),
    )


@router.get("/cities")
async def cities() -> dict[str, Any]:
    items = [city_brief(c) for c in all_cities()]
    return {"cities": items, "count": len(items)}


@router.get("/tools")
async def tools() -> dict[str, Any]:
    return {
        "tools": [
            {
                "name": t["name"],
                "desc": t["desc"],
                "args": t.get("args") or [],
                "optional_args": t.get("optional_args") or [],
            }
            for t in TOOLS
        ]
    }


@router.post("/chat")
async def chat(req: ChatRequest, request: Request) -> dict[str, Any]:
    db = _db(request)
    _rate_limit(f"chat:{req.user_id}")
    overrides = None
    if req.llm_config:
        overrides = {
            "baseURL": req.llm_config.baseURL,
            "apiKey": req.llm_config.apiKey,
            "model": req.llm_config.model,
            "enabled": req.llm_config.enabled,
        }
    try:
        result = await run_travel_agent(
            user_input=req.text.strip(),
            session_id=req.session_id,
            user_id=req.user_id or "anonymous",
            db=db,
            llm_overrides=overrides,
            force_replan=req.force_replan,
        )
        return result
    except Exception as exc:  # noqa: BLE001
        metrics.record_failure(0)
        return {
            "ok": False,
            "error": str(exc),
            "intro": "处理失败，请稍后重试",
            "session_id": req.session_id,
        }


@router.get("/sessions")
async def list_sessions(request: Request, user_id: str = "anonymous") -> dict[str, Any]:
    db = _db(request)
    memory = MemoryStore(db)
    return {"sessions": memory.db.list_sessions(user_id)}


@router.get("/sessions/{session_id}")
async def get_session(session_id: str, request: Request) -> dict[str, Any]:
    db = _db(request)
    session = db.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="会话不存在")
    messages = db.list_messages_with_payload(session_id, limit=100)
    trip = db.latest_trip(session_id)
    # enrich messages without payload from trip result for last assistant turn
    if trip and trip.get("result"):
        for m in reversed(messages):
            if m.get("role") == "assistant" and not m.get("payload"):
                m["payload"] = {
                    "transport": trip["result"].get("transport"),
                    "itinerary": trip["result"].get("itinerary"),
                    "weather": trip["result"].get("weather"),
                    "culture": trip["result"].get("culture"),
                    "hotels": trip["result"].get("hotels"),
                    "suggestions": trip["result"].get("suggestions"),
                }
                break
    return {
        "session": session,
        "messages": messages,
        "trip": trip,
        "share_url": f"/share/{session_id}",
    }


@router.get("/sessions/{session_id}/messages")
async def session_messages(session_id: str, request: Request, limit: int = 100) -> dict[str, Any]:
    db = _db(request)
    session = db.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="会话不存在")
    messages = db.list_messages_with_payload(session_id, limit=min(200, limit))
    return {
        "session_id": session_id,
        "title": session.get("title"),
        "count": len(messages),
        "messages": messages,
        "share_url": f"/share/{session_id}",
    }


@router.post("/share")
async def create_share(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    db = _db(request)
    session_id = str(body.get("session_id") or "")
    user_id = str(body.get("user_id") or "anonymous")
    if not session_id:
        raise HTTPException(status_code=400, detail="缺少 session_id")
    session = db.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="会话不存在")
    trip = db.latest_trip(session_id)
    payload = {
        "title": session.get("title"),
        "messages": db.list_messages_with_payload(session_id, limit=50),
        "trip": trip,
        "working_memory": session.get("working_memory"),
        "digest": session.get("digest"),
    }
    token = db.create_share(
        session_id=session_id,
        user_id=user_id,
        title=session.get("title") or "旅行方案",
        payload=payload,
        trip_id=(trip or {}).get("id") or "",
    )
    return {
        "ok": True,
        "token": token,
        "share_url": f"/share/{token}",
        "session_share_url": f"/share/{session_id}",
    }


@router.get("/share/{token}")
async def get_share(token: str, request: Request) -> dict[str, Any]:
    db = _db(request)
    # token may be share token OR session id (convenient)
    share = db.get_share(token)
    if share:
        return {"ok": True, "type": "token", "share": share, "payload": share.get("payload") or {}}
    session = db.get_session(token)
    if session:
        trip = db.latest_trip(token)
        messages = db.list_messages_with_payload(token, limit=50)
        return {
            "ok": True,
            "type": "session",
            "share": {
                "token": token,
                "session_id": token,
                "title": session.get("title"),
                "created_at": session.get("created_at"),
            },
            "payload": {
                "title": session.get("title"),
                "messages": messages,
                "trip": trip,
            },
        }
    raise HTTPException(status_code=404, detail="分享不存在或已过期")


@router.get("/trips")
async def list_trips(request: Request, user_id: str = "anonymous", limit: int = 20) -> dict[str, Any]:
    db = _db(request)
    rows = db.query_all(
        "SELECT id,session_id,title,departure,destination,version,updated_at FROM trips WHERE user_id=? ORDER BY updated_at DESC LIMIT ?",
        (user_id, limit),
    )
    return {"trips": rows}


@router.get("/trips/{trip_id}")
async def get_trip(trip_id: str, request: Request) -> dict[str, Any]:
    db = _db(request)
    trip = db.get_trip(trip_id)
    if not trip:
        raise HTTPException(status_code=404, detail="行程不存在")
    return {"trip": trip, "share_url": f"/share/{trip.get('session_id')}"}


@router.get("/memory/{session_id}")
async def memory_panel(session_id: str, request: Request, user_id: str = "anonymous") -> dict[str, Any]:
    db = _db(request)
    memory = MemoryStore(db)
    return memory.panel(user_id, session_id)


@router.post("/memory/compact")
async def compact_memory(request: Request, session_id: str, user_id: str = "anonymous") -> dict[str, Any]:
    db = _db(request)
    settings = get_settings()
    memory = MemoryStore(db)
    compressor = ContextCompressor(settings)
    loaded = memory.load_session(session_id, user_id)
    messages, digest, meta = compressor.compress_history_if_needed(loaded["messages"], loaded["digest"])
    memory.update_digest(session_id, digest)
    return {
        "ok": True,
        "session_id": session_id,
        "compress": meta,
        "digest": digest,
        "retained_messages": len(messages),
    }


@router.get("/metrics")
async def get_metrics() -> dict[str, Any]:
    return metrics.snapshot()


@router.post("/tools/invoke")
async def invoke_tool(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    _rate_limit("tool")
    name = str(body.get("name") or "")
    args = body.get("args") or {}
    return call_tool(name, args)
