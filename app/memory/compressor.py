"""Claude Code-inspired context compression and token budgeting.

Design goals (fixing reference project gaps):
1. Never send raw tool JSON dumps to the LLM — compress to fact sheets.
2. Tiered history: system → recalled long-term facts → session digest →
   working memory → recent turns only.
3. Auto-compress history when message count / estimated tokens exceed budget.
4. Extract durable facts to long-term memory, then drop verbose turns.
5. Track compress events so the UI can show token savings.
"""

from __future__ import annotations

import re
from typing import Any

from app.config import Settings, get_settings
from app.observability.metrics import metrics

# Approximate: CJK chars ~1 token, latin words ~1.3 tokens/word
_CJK = re.compile(r"[一-鿿㐀-䶿]")


def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    cjk = len(_CJK.findall(text))
    rest = re.sub(r"[一-鿿㐀-䶿]", " ", text)
    words = len([w for w in re.split(r"\s+", rest) if w])
    return int(cjk * 1.0 + words * 1.3 + 2)


def estimate_messages_tokens(messages: list[dict[str, Any]]) -> int:
    total = 0
    for m in messages:
        total += estimate_tokens(str(m.get("content") or "")) + 4
    return total


def fact_sheet_truncate(tool_results: list[dict[str, Any]], max_chars: int = 1800) -> str:
    """Compress tool payloads into a compact fact sheet for LLM prompts."""
    lines: list[str] = []
    for r in tool_results:
        if not r.get("ok", True):
            lines.append(f"[{r.get('tool','?')}] 失败：{r.get('error','')}")
            continue
        tool = r.get("tool", "?")
        data = r.get("data") or {}
        if tool == "list_cities":
            names = [c.get("name") for c in data if isinstance(c, dict)][:20]
            lines.append(f"[list_cities] {len(data)}城：" + "、".join(names))
        elif tool == "get_city_profile":
            lines.append(
                f"[profile] {data.get('name')}：{data.get('tagline')}。"
                f"简介：{(data.get('description') or '')[:80]} "
                f"特色：{'、'.join(data.get('highlights') or [])} "
                f"气候：{(data.get('climateNote') or '')[:60]}"
            )
        elif tool == "plan_transport":
            routes = data.get("routes") or []
            parts = [
                f"{x.get('title')}({x.get('timeText')},{x.get('costText')},换乘{x.get('transfers')})"
                for x in routes[:6]
            ]
            lines.append("[transport] " + "；".join(parts) + (f" 推荐：{data.get('recommend','')}" if data.get("recommend") else ""))
        elif tool == "plan_itinerary":
            overview = data.get("overview") or ""
            daily = data.get("daily") or []
            day_bits = []
            for day in daily[:5]:
                entries = day.get("entries") or []
                timeline = "→".join(f"{e.get('time')}{e.get('title')}" for e in entries[:5])
                day_bits.append(f"D{day.get('day')}({day.get('theme')}):{timeline}")
            hotels = data.get("hotels") or {}
            lines.append(
                f"[itinerary] {overview} 酒店：{hotels.get('name')}({hotels.get('price')}元) "
                + " ".join(day_bits)
            )
        elif tool == "get_weather_advice":
            band = data.get("band") or {}
            gear = data.get("gear") or []
            gear_bits = []
            for g in gear[:6]:
                if isinstance(g, dict):
                    gear_bits.append(f"{g.get('emoji','')}{g.get('item','')}")
                else:
                    gear_bits.append(str(g))
            lines.append(
                f"[weather] {data.get('summary','')} 穿搭：{band.get('label')} "
                f"({(band.get('summary') or '')[:40]}) 装备：{'、'.join(gear_bits)}"
            )
        elif tool == "get_culture_stories":
            history = (data.get("history") or "")[:100]
            stories = (data.get("stories") or [])
            tops = data.get("topAttractions") or []
            lines.append(
                f"[culture] 历史：{history}… 故事：{'；'.join(stories)[:120]} "
                + "景点：" + "；".join(f"{a.get('name')}" for a in tops[:3])
            )
        elif tool == "get_hotels":
            opts = data.get("hotel_options") or []
            rec = data.get("recommended") or {}
            lines.append(
                f"[hotels] {data.get('city')}："
                + "；".join(
                    f"{o.get('tierLabel')}{o.get('name')}¥{o.get('price')}({o.get('area')})"
                    for o in opts[:3]
                )
                + (f" 推荐：{rec.get('name')}¥{rec.get('price')}" if rec.get("name") else "")
            )
        else:
            raw = str(data)
            lines.append(f"[{tool}] {raw[:220]}")
    sheet = "\n".join(lines)
    if max_chars and len(sheet) > max_chars:
        sheet = sheet[: max_chars - 1] + "…"
    return sheet


def summarize_messages(messages: list[dict[str, Any]]) -> str:
    """Rule-based session digest — no extra LLM call required."""
    bits: list[str] = []
    for m in messages:
        role = m.get("role") or ""
        content = str(m.get("content") or "").strip()
        if not content:
            continue
        compact = re.sub(r"\s+", " ", content)
        if len(compact) > 80:
            compact = compact[:80] + "…"
        prefix = "用户" if role == "user" else "助手"
        bits.append(f"{prefix}：{compact}")
        if len(bits) >= 8:
            break
    return " | ".join(bits) if bits else "（暂无历史）"


def extract_preference_candidates(text: str) -> list[tuple[str, str]]:
    """Heuristic fact extraction for long-term memory (cheap, no LLM)."""
    found: list[tuple[str, str]] = []
    if any(k in text for k in ("经济", "穷游", "便宜", "省钱")):
        found.append(("budget_style", "偏好经济/穷游"))
    if any(k in text for k in ("豪华", "奢侈", "高端", "轻奢")):
        found.append(("budget_style", "偏好豪华/舒适高端"))
    if any(k in text for k in ("美食", "吃货", "小吃", "火锅", "烧烤")):
        found.append(("interest_food", "对当地美食特别感兴趣"))
    if any(k in text for k in ("历史", "文化", "博物馆", "古迹")):
        found.append(("interest_culture", "偏好历史文化类景点"))
    if any(k in text for k in ("亲子", "带娃", "孩子")):
        found.append(("travel_party", "可能有亲子出行需求"))
    if any(k in text for k in ("慢", "休闲", "轻松", "不赶")):
        found.append(("pace", "偏好慢节奏休闲行程"))
    if any(k in text for k in ("轮渡", "游轮", "坐船", "邮轮")):
        found.append(("transport_pref", "偏好水上交通/游轮"))
    dep = re.search(r"从([^，,。 ]+?)到", text)
    if dep:
        found.append(("visited_from", f"常从{dep.group(1)}出发"))
    dst = re.search(r"到([^，,。 ，]+)", text)
    if dst:
        city = re.sub(r"(，|,|。|出发|玩).*$", "", dst.group(1))
        if 1 < len(city) <= 8:
            found.append(("interest_city", f"关注目的地：{city}"))
    return found


class ContextCompressor:
    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self.events: list[dict[str, Any]] = []

    def build_messages_for_llm(
        self,
        *,
        system_prompt: str,
        session_digest: str,
        long_term_facts: list[str],
        working_memory: dict[str, Any] | None,
        recent_messages: list[dict[str, Any]],
        user_input: str,
        extra_context: str = "",
    ) -> list[dict[str, Any]]:
        """Assemble tiered context for an LLM call under token budget."""
        budget = self.settings.context_token_budget
        parts: list[str] = []

        if long_term_facts:
            parts.append("【长期记忆】\n" + "\n".join(f"- {f}" for f in long_term_facts[:8]))
        if working_memory:
            wm = self._compact_working_memory(working_memory)
            if wm:
                parts.append("【工作记忆】\n" + wm)
        if session_digest:
            parts.append("【会话摘要】\n" + session_digest)
        if extra_context:
            parts.append(extra_context)

        system = system_prompt.strip()
        # recent turns only
        recents: list[dict[str, Any]] = []
        keep_n = self.settings.recent_turns_keep
        for m in recent_messages[-keep_n:]:
            content = str(m.get("content") or "")
            # strip huge payloads from assistant meta if any leaked
            if len(content) > 1200:
                content = content[:1200] + "…(已截断)"
            recents.append({"role": m.get("role") or "user", "content": content})

        messages = [{"role": "system", "content": system}]
        if parts:
            messages.append(
                {
                    "role": "system",
                    "content": "以下是你需要参考的压缩上下文（勿复述全文）：\n"
                    + "\n\n".join(parts),
                }
            )
        messages.extend(recents)
        messages.append({"role": "user", "content": user_input})

        # enforce budget by dropping oldest recent turns first (keep system tiers)
        est = estimate_messages_tokens(messages)
        if est > budget and len(messages) > 3:
            saved = 0
            while estimate_messages_tokens(messages) > budget and len(messages) > 3:
                # drop first non-system after system/context
                idx = 1 if messages[1]["role"] == "system" else 0
                # find first user/assistant after system blocks
                for i, m in enumerate(messages):
                    if m["role"] in ("user", "assistant") and i < len(messages) - 1:
                        idx = i
                        break
                dropped = messages.pop(idx)
                saved += estimate_tokens(dropped.get("content") or "")
            if saved:
                metrics.record_compress(saved)
                self.events.append(
                    {
                        "type": "compress_context",
                        "tokens_saved_estimate": saved,
                        "reason": "token_budget",
                    }
                )
        return messages

    @staticmethod
    def _compact_working_memory(wm: dict[str, Any]) -> str:
        keys = [
            "intent",
            "departure",
            "destination",
            "date",
            "days",
            "budget",
            "mode",
            "last_result_keys",
        ]
        lines = []
        for k in keys:
            if wm.get(k) not in (None, "", [], {}):
                val = wm[k]
                if isinstance(val, (list, dict)):
                    val = json_compact(val)
                lines.append(f"{k}={val}")
        return "；".join(lines)

    def compress_history_if_needed(
        self,
        messages: list[dict[str, Any]],
        digest: str,
    ) -> tuple[list[dict[str, Any]], str, dict[str, Any]]:
        """Compress raw session history when count/token thresholds exceeded.

        Returns (retained_recent_messages, new_digest, compress_meta)
        """
        threshold_n = self.settings.history_compress_at
        tokens = estimate_messages_tokens(messages)
        meta = {
            "compressed": False,
            "before_count": len(messages),
            "before_tokens": tokens,
            "saved_tokens_estimate": 0,
        }
        if len(messages) < threshold_n and tokens <= self.settings.context_token_budget * 1.2:
            return messages, digest, meta

        # Keep only the most recent turns in active context; fold older into digest.
        keep = self.settings.recent_turns_keep
        older = messages[:-keep] if len(messages) > keep else []
        recent = messages[-keep:] if len(messages) > keep else list(messages)
        older_digest = summarize_messages(older)
        if older_digest and older_digest != "（暂无历史）":
            if digest:
                new_digest = f"{digest} || {older_digest}"
            else:
                new_digest = older_digest
        else:
            new_digest = digest
        # hard-cap digest length
        if len(new_digest) > 900:
            new_digest = new_digest[:900] + "…"
        saved = estimate_messages_tokens(older)
        meta.update(
            {
                "compressed": True,
                "after_count": len(recent),
                "saved_tokens_estimate": saved,
            }
        )
        if saved:
            metrics.record_compress(saved)
            self.events.append(
                {
                    "type": "compress_history",
                    "dropped_messages": len(older),
                    "tokens_saved_estimate": saved,
                }
            )
        return recent, new_digest, meta

    def should_extract_facts(self, user_text: str) -> bool:
        return bool(extract_preference_candidates(user_text))


def json_compact(value: Any) -> str:
    import json

    try:
        s = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    except Exception:
        s = str(value)
    return s if len(s) <= 120 else s[:120] + "…"
