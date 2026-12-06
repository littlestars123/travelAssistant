"""Core agent + tools tests (offline rule mode)."""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ.setdefault("LLM_MODE", "demo")
os.environ.setdefault("DB_PATH", str(ROOT / "data" / "storage" / "test_travel.db"))


def test_tools_transport():
    from app.tools.transport import plan_routes

    result = plan_routes("北京", "杭州", 5)
    assert result["ok"] if "ok" in result else True
    assert result["routes"]
    assert result["from"]["name"] == "北京"
    assert result["to"]["name"] == "杭州"
    assert result["recommend"]


def test_tools_itinerary():
    from app.tools.itinerary import build_itinerary

    plan = build_itinerary("杭州", "2026-10-01", 3, "comfort")
    assert plan["city"] == "杭州"
    assert len(plan["daily"]) == 3
    assert plan["budget"]["total"] > 0
    assert plan["hotels"]["nights"] == 2


def test_tools_weather():
    from app.tools.weather import build_weather

    w = build_weather("哈尔滨", "2026-01-10", 3)
    assert w["avgTemp"] < 10
    assert w["band"]["label"] in ("极寒", "严寒", "冷")


def test_tools_culture():
    from app.tools.culture import build_culture

    c = build_culture("西安")
    assert c["cityName"] == "西安"
    assert c["history"]
    assert c["topAttractions"]


def test_agent_rule_mode():
    from app.db import Database
    from app.agent.graph import run_travel_agent

    db_path = str(ROOT / "data" / "storage" / "test_agent.db")
    if Path(db_path).exists():
        Path(db_path).unlink()
    db = Database(db_path)
    db.init_db()
    result = asyncio.run(
        run_travel_agent(
            user_input="从北京到杭州，2026-12-20出发，玩3天，经济出行",
            session_id="",
            user_id="tester",
            db=db,
            llm_overrides={"enabled": False},
        )
    )
    assert result["ok"] is True
    assert result["intent"] in ("create", "adjust")
    assert result["session_id"]
    assert result["intro"]
    assert result["itinerary"] or result["transport"]
    assert "usage" in result
    assert "memory" in result
    db.close()


def test_memory_compress():
    from app.memory.compressor import ContextCompressor, estimate_tokens

    c = ContextCompressor()
    messages = [{"role": "user", "content": f"这是第{i}条历史消息，内容较长用来测试压缩机制"} for i in range(20)]
    recent, digest, meta = c.compress_history_if_needed(messages, "")
    assert meta["compressed"] is True
    assert len(recent) <= 20
    assert digest
    assert estimate_tokens("从北京到杭州玩3天") > 0


def test_memory_store():
    from app.db import Database
    from app.memory.store import MemoryStore
    from pathlib import Path

    db_path = str(ROOT / "data" / "storage" / "test_mem.db")
    if Path(db_path).exists():
        Path(db_path).unlink()
    db = Database(db_path)
    db.init_db()
    mem = MemoryStore(db)
    loaded = mem.load_session("", "u1")
    sid = loaded["session_id"]
    mem.save_user_turn(sid, "我喜欢经济穷游，从北京到成都玩3天")
    mem.learn_from_text("u1", sid, "我喜欢经济穷游，从北京到成都玩3天")
    facts = mem.recall("u1", "穷游 偏好")
    assert facts
    panel = mem.panel("u1", sid)
    assert panel["long_term"]
    db.close()


if __name__ == "__main__":
    test_tools_transport()
    test_tools_itinerary()
    test_tools_weather()
    test_tools_culture()
    test_agent_rule_mode()
    test_memory_compress()
    test_memory_store()
    print("ALL TESTS PASSED")
