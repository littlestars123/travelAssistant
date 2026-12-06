"""SQLite layer: sessions, messages, memory, trips, usage traces."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from typing import Any


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Database:
    def __init__(self, db_path: str) -> None:
        self._path = db_path
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def init_db(self) -> None:
        with self._lock:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL DEFAULT 'anonymous',
                    title TEXT NOT NULL DEFAULT '',
                    digest TEXT NOT NULL DEFAULT '',
                    working_memory TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    meta TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS memories (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    key TEXT NOT NULL,
                    content TEXT NOT NULL,
                    source_session TEXT NOT NULL DEFAULT '',
                    importance REAL NOT NULL DEFAULT 0.5,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_memories_user ON memories(user_id, kind);
                CREATE TABLE IF NOT EXISTS trips (
                    id TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    departure TEXT NOT NULL DEFAULT '',
                    destination TEXT NOT NULL DEFAULT '',
                    params TEXT NOT NULL DEFAULT '{}',
                    result TEXT NOT NULL DEFAULT '{}',
                    version INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS agent_runs (
                    id TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    intent TEXT NOT NULL DEFAULT '',
                    mode TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'ok',
                    prompt_tokens INTEGER NOT NULL DEFAULT 0,
                    completion_tokens INTEGER NOT NULL DEFAULT 0,
                    total_tokens INTEGER NOT NULL DEFAULT 0,
                    duration_ms INTEGER NOT NULL DEFAULT 0,
                    stages TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS plan_cache (
                    cache_key TEXT PRIMARY KEY,
                    payload TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS shares (
                    token TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    trip_id TEXT NOT NULL DEFAULT '',
                    user_id TEXT NOT NULL DEFAULT 'anonymous',
                    title TEXT NOT NULL DEFAULT '',
                    payload TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL
                );
                """
            )
            self._conn.commit()

    def create_share(self, session_id: str, user_id: str, title: str, payload: dict[str, Any], trip_id: str = "") -> str:
        import uuid

        token = uuid.uuid4().hex[:12]
        self.execute(
            "INSERT INTO shares(token,session_id,trip_id,user_id,title,payload,created_at) VALUES(?,?,?,?,?,?,?)",
            (
                token,
                session_id,
                trip_id,
                user_id,
                title,
                json.dumps(payload, ensure_ascii=False),
                _now(),
            ),
        )
        return token

    def get_share(self, token: str) -> dict[str, Any] | None:
        row = self.query_one("SELECT * FROM shares WHERE token=?", (token,))
        if not row:
            return None
        try:
            row["payload"] = json.loads(row.get("payload") or "{}")
        except Exception:
            row["payload"] = {}
        return row

    def list_messages_with_payload(self, session_id: str, limit: int = 100) -> list[dict[str, Any]]:
        rows = self.get_messages(session_id, limit=limit)
        for r in rows:
            meta = r.get("meta") or {}
            payload = meta.get("payload") or {}
            if payload:
                r["payload"] = payload
        return rows

    def execute(self, sql: str, params: tuple = ()) -> int:
        with self._lock:
            cur = self._conn.execute(sql, params)
            self._conn.commit()
            return cur.lastrowid

    def query_all(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(sql, params).fetchall()
            return [dict(r) for r in rows]

    def query_one(self, sql: str, params: tuple = ()) -> dict[str, Any] | None:
        rows = self.query_all(sql, params)
        return rows[0] if rows else None

    # ---------- sessions ----------

    def ensure_session(self, session_id: str, user_id: str = "anonymous") -> dict[str, Any]:
        now = _now()
        if not session_id:
            session_id = uuid.uuid4().hex[:16]
            self.execute(
                "INSERT INTO sessions(id,user_id,title,working_memory,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                (session_id, user_id, "新的旅行会话", "{}", now, now),
            )
            return self.get_session(session_id) or {
                "id": session_id,
                "user_id": user_id,
                "title": "新的旅行会话",
                "digest": "",
                "working_memory": "{}",
                "created_at": now,
                "updated_at": now,
            }
        existing = self.get_session(session_id)
        if existing:
            return existing
        self.execute(
            "INSERT INTO sessions(id,user_id,title,working_memory,created_at,updated_at) VALUES(?,?,?,?,?,?)",
            (session_id, user_id, "新的旅行会话", "{}", now, now),
        )
        return self.get_session(session_id) or {}

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        row = self.query_one("SELECT * FROM sessions WHERE id=?", (session_id,))
        return row

    def update_session(
        self,
        session_id: str,
        *,
        title: str | None = None,
        digest: str | None = None,
        working_memory: dict[str, Any] | None = None,
    ) -> None:
        fields = ["updated_at = ?"]
        values: list[Any] = [_now()]
        if title is not None:
            fields.append("title = ?")
            values.append(title)
        if digest is not None:
            fields.append("digest = ?")
            values.append(digest)
        if working_memory is not None:
            fields.append("working_memory = ?")
            values.append(json.dumps(working_memory, ensure_ascii=False))
        values.append(session_id)
        self.execute(f"UPDATE sessions SET {', '.join(fields)} WHERE id=?", tuple(values))

    def list_sessions(self, user_id: str, limit: int = 30) -> list[dict[str, Any]]:
        return self.query_all(
            "SELECT id,user_id,title,digest,created_at,updated_at FROM sessions WHERE user_id=? ORDER BY updated_at DESC LIMIT ?",
            (user_id, limit),
        )

    # ---------- messages ----------

    def append_message(
        self,
        session_id: str,
        role: str,
        content: str,
        meta: dict[str, Any] | None = None,
    ) -> None:
        self.execute(
            "INSERT INTO messages(session_id,role,content,meta,created_at) VALUES(?,?,?,?,?)",
            (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), _now()),
        )
        self.execute("UPDATE sessions SET updated_at=? WHERE id=?", (_now(), session_id))

    def get_messages(self, session_id: str, limit: int = 100) -> list[dict[str, Any]]:
        rows = self.query_all(
            "SELECT id,session_id,role,content,meta,created_at FROM messages WHERE session_id=? ORDER BY id DESC LIMIT ?",
            (session_id, limit),
        )
        rows.reverse()
        for r in rows:
            try:
                r["meta"] = json.loads(r.get("meta") or "{}")
            except Exception:
                r["meta"] = {}
        return rows

    def count_messages(self, session_id: str) -> int:
        row = self.query_one(
            "SELECT COUNT(*) AS c FROM messages WHERE session_id=?", (session_id,)
        )
        return int((row or {}).get("c") or 0)

    # ---------- long-term memory ----------

    def upsert_memory(
        self,
        user_id: str,
        kind: str,
        key: str,
        content: str,
        source_session: str = "",
        importance: float = 0.6,
    ) -> None:
        now = _now()
        existing = self.query_one(
            "SELECT id FROM memories WHERE user_id=? AND kind=? AND key=?",
            (user_id, kind, key),
        )
        if existing:
            self.execute(
                "UPDATE memories SET content=?, importance=?, updated_at=? WHERE id=?",
                (content, importance, now, existing["id"]),
            )
        else:
            self.execute(
                "INSERT INTO memories(id,user_id,kind,key,content,source_session,importance,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                (uuid.uuid4().hex[:12], user_id, kind, key, content, source_session, importance, now, now),
            )

    def list_memories(self, user_id: str, kind: str | None = None, limit: int = 80) -> list[dict[str, Any]]:
        if kind:
            return self.query_all(
                "SELECT * FROM memories WHERE user_id=? AND kind=? ORDER BY importance DESC, updated_at DESC LIMIT ?",
                (user_id, kind, limit),
            )
        return self.query_all(
            "SELECT * FROM memories WHERE user_id=? ORDER BY importance DESC, updated_at DESC LIMIT ?",
            (user_id, limit),
        )

    def search_memories(self, user_id: str, query: str, limit: int = 8) -> list[dict[str, Any]]:
        rows = self.list_memories(user_id, limit=200)
        tokens = [t for t in "".join(ch if ch.isalnum() else " " for ch in query.lower()).split() if len(t) >= 1]
        scored: list[tuple[float, dict[str, Any]]] = []
        for row in rows:
            text = f"{row.get('key','')} {row.get('content','')}".lower()
            score = 0.0
            for tok in tokens:
                if tok in text:
                    score += 1.0 + float(row.get("importance") or 0.5)
            # kind boost
            if row.get("kind") == "preference" and any(t in ("喜欢", "偏好", "prefer", "like") for t in tokens):
                score += 0.8
            if score > 0:
                scored.append((score, row))
        scored.sort(key=lambda x: x[0], reverse=True)
        return [r for _, r in scored[:limit]]

    # ---------- trips ----------

    def save_trip(
        self,
        session_id: str,
        user_id: str,
        title: str,
        departure: str,
        destination: str,
        params: dict[str, Any],
        result: dict[str, Any],
        trip_id: str = "",
    ) -> str:
        now = _now()
        if trip_id:
            self.execute(
                "UPDATE trips SET title=?, departure=?, destination=?, params=?, result=?, version=version+1, updated_at=? WHERE id=?",
                (
                    title,
                    departure,
                    destination,
                    json.dumps(params, ensure_ascii=False),
                    json.dumps(result, ensure_ascii=False),
                    now,
                    trip_id,
                ),
            )
            return trip_id
        trip_id = uuid.uuid4().hex[:12]
        self.execute(
            "INSERT INTO trips(id,session_id,user_id,title,departure,destination,params,result,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?,?)",
            (
                trip_id,
                session_id,
                user_id,
                title,
                departure,
                destination,
                json.dumps(params, ensure_ascii=False),
                json.dumps(result, ensure_ascii=False),
                now,
                now,
            ),
        )
        return trip_id

    def get_trip(self, trip_id: str) -> dict[str, Any] | None:
        row = self.query_one("SELECT * FROM trips WHERE id=?", (trip_id,))
        if not row:
            return None
        try:
            row["params"] = json.loads(row.get("params") or "{}")
        except Exception:
            row["params"] = {}
        try:
            row["result"] = json.loads(row.get("result") or "{}")
        except Exception:
            row["result"] = {}
        return row

    def latest_trip(self, session_id: str) -> dict[str, Any] | None:
        row = self.query_one(
            "SELECT id FROM trips WHERE session_id=? ORDER BY updated_at DESC LIMIT 1",
            (session_id,),
        )
        return self.get_trip(row["id"]) if row else None

    # ---------- runs & cache ----------

    def record_run(
        self,
        session_id: str,
        intent: str,
        mode: str,
        status: str,
        prompt_tokens: int,
        completion_tokens: int,
        duration_ms: int,
        stages: list[dict[str, Any]],
    ) -> None:
        self.execute(
            "INSERT INTO agent_runs(id,session_id,intent,mode,status,prompt_tokens,completion_tokens,total_tokens,duration_ms,stages,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (
                uuid.uuid4().hex[:12],
                session_id,
                intent,
                mode,
                status,
                int(prompt_tokens or 0),
                int(completion_tokens or 0),
                int(prompt_tokens or 0) + int(completion_tokens or 0),
                int(duration_ms or 0),
                json.dumps(stages, ensure_ascii=False),
                _now(),
            ),
        )

    def get_plan_cache(self, key: str) -> dict[str, Any] | None:
        row = self.query_one("SELECT payload FROM plan_cache WHERE cache_key=?", (key,))
        if not row:
            return None
        try:
            return json.loads(row["payload"])
        except Exception:
            return None

    def set_plan_cache(self, key: str, payload: dict[str, Any]) -> None:
        self.execute(
            "INSERT OR REPLACE INTO plan_cache(cache_key,payload,created_at) VALUES(?,?,?)",
            (key, json.dumps(payload, ensure_ascii=False), _now()),
        )
