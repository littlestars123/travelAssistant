"""Short/long-term memory store + recall (Claude Code memory design, lightweight)."""

from __future__ import annotations

from typing import Any

from app.config import Settings, get_settings
from app.db import Database
from app.memory.compressor import extract_preference_candidates


class MemoryStore:
    """Three-layer memory:
    - Short-term: session messages + digest (SQLite sessions/messages)
    - Working memory: active trip compact state
    - Long-term: user preferences / cities / facts (SQLite memories)
    """

    def __init__(self, db: Database, settings: Settings | None = None) -> None:
        self.db = db
        self.settings = settings or get_settings()

    # ---------- short-term ----------

    def load_session(self, session_id: str, user_id: str) -> dict[str, Any]:
        session = self.db.ensure_session(session_id, user_id)
        sid = session.get("id") or session_id
        messages = self.db.get_messages(sid, limit=80)
        wm_raw = session.get("working_memory") or "{}"
        import json

        try:
            working_memory = json.loads(wm_raw) if isinstance(wm_raw, str) else (wm_raw or {})
        except Exception:
            working_memory = {}
        return {
            "session": session,
            "session_id": sid,
            "messages": messages,
            "digest": session.get("digest") or "",
            "working_memory": working_memory,
        }

    def save_user_turn(self, session_id: str, content: str) -> None:
        self.db.append_message(session_id, "user", content)

    def save_assistant_turn(
        self, session_id: str, content: str, meta: dict[str, Any] | None = None
    ) -> None:
        self.db.append_message(session_id, "assistant", content, meta)

    def update_digest(self, session_id: str, digest: str) -> None:
        self.db.update_session(session_id, digest=digest)

    def update_working_memory(self, session_id: str, wm: dict[str, Any]) -> None:
        self.db.update_session(session_id, working_memory=wm)

    # ---------- long-term ----------

    def recall(self, user_id: str, query: str, top_k: int | None = None) -> list[str]:
        top_k = top_k or self.settings.memory_recall_top_k
        rows = self.db.search_memories(user_id, query, limit=top_k)
        facts: list[str] = []
        for r in rows:
            facts.append(f"[{r.get('kind')}] {r.get('key')}: {r.get('content')}")
        # always include high-importance preferences if few keyword hits
        if len(facts) < 2:
            prefs = self.db.list_memories(user_id, kind="preference", limit=3)
            for p in prefs:
                text = f"[preference] {p.get('key')}: {p.get('content')}"
                if text not in facts:
                    facts.append(text)
        return facts[:top_k]

    def learn_from_text(
        self,
        user_id: str,
        session_id: str,
        text: str,
        extra: list[tuple[str, str, float]] | None = None,
    ) -> list[dict[str, str]]:
        """Extract + persist long-term memories from a user utterance."""
        saved: list[dict[str, str]] = []
        for key, content in extract_preference_candidates(text):
            self.db.upsert_memory(
                user_id,
                "preference",
                key,
                content,
                source_session=session_id,
                importance=0.75 if key.startswith("interest") else 0.65,
            )
            saved.append({"kind": "preference", "key": key, "content": content})
        for kind, key, importance in extra or []:
            # content provided by caller through key convention "key|content"
            if "|" in key:
                k, c = key.split("|", 1)
            else:
                k, c = key, key
            self.db.upsert_memory(
                user_id, kind, k, c, source_session=session_id, importance=importance
            )
            saved.append({"kind": kind, "key": k, "content": c})
        # cap size
        rows = self.db.list_memories(user_id, limit=200)
        if len(rows) > self.settings.max_long_term_memories:
            for row in rows[self.settings.max_long_term_memories :]:
                self.db.execute("DELETE FROM memories WHERE id=?", (row["id"],))
        return saved

    def remember_trip_summary(
        self, user_id: str, session_id: str, departure: str, destination: str, days: int
    ) -> None:
        key = f"trip_{departure}_{destination}"
        self.db.upsert_memory(
            user_id,
            "episodic",
            key,
            f"曾规划 {departure}→{destination}，{days}天",
            source_session=session_id,
            importance=0.55,
        )

    def list_all(self, user_id: str) -> list[dict[str, Any]]:
        return self.db.list_memories(user_id, limit=80)

    def panel(self, user_id: str, session_id: str) -> dict[str, Any]:
        session = self.db.get_session(session_id) or {}
        messages = self.db.get_messages(session_id, limit=20)
        return {
            "session": {
                "id": session.get("id"),
                "title": session.get("title"),
                "digest": session.get("digest"),
                "updated_at": session.get("updated_at"),
            },
            "short_term_count": self.db.count_messages(session_id),
            "recent_messages": [
                {"role": m.get("role"), "content": (m.get("content") or "")[:200]}
                for m in messages[-8:]
            ],
            "long_term": self.list_all(user_id),
        }
