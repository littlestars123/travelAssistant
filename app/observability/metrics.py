"""In-process metrics: tokens, stages, compress events, tool calls."""

from __future__ import annotations

import threading
import time
from collections import Counter, deque
from typing import Any


class AgentMetrics:
    def __init__(self, max_samples: int = 500) -> None:
        self._lock = threading.Lock()
        self.started_at = time.time()
        self.request_count = 0
        self.success_count = 0
        self.failure_count = 0
        self.latency_ms: deque[float] = deque(maxlen=max_samples)
        self.stage_counts: Counter[str] = Counter()
        self.tool_counts: Counter[str] = Counter()
        self.llm_calls = 0
        self.prompt_tokens = 0
        self.completion_tokens = 0
        self.total_tokens = 0
        self.compress_events = 0
        self.tokens_saved_estimate = 0
        self.plan_cache_hits = 0
        self.local_adjust_count = 0

    def record_request(self) -> None:
        with self._lock:
            self.request_count += 1

    def record_success(self, latency_ms: float) -> None:
        with self._lock:
            self.success_count += 1
            self.latency_ms.append(latency_ms)

    def record_failure(self, latency_ms: float) -> None:
        with self._lock:
            self.failure_count += 1
            self.latency_ms.append(latency_ms)

    def record_stage(self, stage: str) -> None:
        with self._lock:
            self.stage_counts[stage] += 1

    def record_tool(self, name: str) -> None:
        with self._lock:
            self.tool_counts[name] += 1

    def record_llm_usage(self, prompt_tokens: int, completion_tokens: int) -> None:
        with self._lock:
            self.llm_calls += 1
            self.prompt_tokens += int(prompt_tokens or 0)
            self.completion_tokens += int(completion_tokens or 0)
            self.total_tokens += int(prompt_tokens or 0) + int(completion_tokens or 0)

    def record_compress(self, tokens_saved: int = 0) -> None:
        with self._lock:
            self.compress_events += 1
            self.tokens_saved_estimate += int(tokens_saved or 0)

    def record_plan_cache_hit(self) -> None:
        with self._lock:
            self.plan_cache_hits += 1

    def record_local_adjust(self) -> None:
        with self._lock:
            self.local_adjust_count += 1

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            lat = list(self.latency_ms)
            avg = sum(lat) / len(lat) if lat else 0
            return {
                "uptime_s": round(time.time() - self.started_at, 1),
                "requests": self.request_count,
                "success": self.success_count,
                "failure": self.failure_count,
                "avg_latency_ms": round(avg, 1),
                "stages": dict(self.stage_counts),
                "tools": dict(self.tool_counts),
                "llm_calls": self.llm_calls,
                "prompt_tokens": self.prompt_tokens,
                "completion_tokens": self.completion_tokens,
                "total_tokens": self.total_tokens,
                "compress_events": self.compress_events,
                "tokens_saved_estimate": self.tokens_saved_estimate,
                "plan_cache_hits": self.plan_cache_hits,
                "local_adjusts": self.local_adjust_count,
            }


metrics = AgentMetrics()
