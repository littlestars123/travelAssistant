"""LangGraph state definition."""

from __future__ import annotations

from operator import add
from typing import Annotated, Any, TypedDict


def _trace_reducer(left: list[dict[str, Any]] | None, right: Any) -> list[dict[str, Any]]:
    if right is None:
        return list(left or [])
    return list(left or []) + list(right)


class TravelState(TypedDict, total=False):
    user_input: str
    user_id: str
    session_id: str
    intent: str
    params: dict[str, Any]
    changed_fields: list[str]
    notes: list[str]
    tool_steps: list[dict[str, Any]]
    tool_results: Annotated[list[dict[str, Any]], _trace_reducer]
    fact_sheet: str
    mode: str
    response: str
    transport: dict[str, Any] | None
    itinerary: dict[str, Any] | None
    weather: dict[str, Any] | None
    culture: dict[str, Any] | None
    suggestions: list[dict[str, str]]
    agent_trace: Annotated[list[dict[str, Any]], _trace_reducer]
    long_term_facts: list[str]
    session_digest: str
    working_memory: dict[str, Any]
    recent_messages: list[dict[str, Any]]
    memory_events: list[dict[str, Any]]
    usage: dict[str, Any]
    llm_overrides: dict[str, Any]
    quality_ok: bool
    retry_count: int
    cached_plan: bool
    plan_cache_key: str
    prefer_sea: bool
    error: str
