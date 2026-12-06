"""API request/response models."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class LLMConfigIn(BaseModel):
    baseURL: str = ""
    apiKey: str = ""
    model: str = ""
    enabled: bool = True


class ChatRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    session_id: str = ""
    user_id: str = Field(default="anonymous")
    llm_config: LLMConfigIn | None = None
    force_replan: bool = False


class ChatResponse(BaseModel):
    ok: bool = True
    mode: str = "rule"
    session_id: str = ""
    intent: str = "create"
    parsed: dict[str, Any] = {}
    intro: str = ""
    transport: dict[str, Any] | None = None
    itinerary: dict[str, Any] | None = None
    weather: dict[str, Any] | None = None
    culture: dict[str, Any] | None = None
    suggestions: list[dict[str, str]] = []
    agent_trace: list[dict[str, Any]] = []
    memory: dict[str, Any] = {}
    usage: dict[str, Any] = {}
    notes: list[str] = []
    error: str = ""


class ConfigResponse(BaseModel):
    llm: dict[str, Any]
    memory: dict[str, Any]
    tokens: dict[str, Any]
