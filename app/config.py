"""Lightweight settings with env / .env override."""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


_load_dotenv(PROJECT_ROOT / ".env")


def _as_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class Settings:
    app_name: str = "Travel Agent"
    environment: str = os.getenv("ENVIRONMENT", "development")
    host: str = os.getenv("HOST", "127.0.0.1")
    port: int = int(os.getenv("PORT", "8080"))

    db_path: str = os.getenv("DB_PATH", str(PROJECT_ROOT / "data" / "storage" / "travel.db"))
    frontend_dir: str = os.getenv("FRONTEND_DIR", str(PROJECT_ROOT / "frontend"))
    data_dir: str = os.getenv("DATA_DIR", str(PROJECT_ROOT / "app" / "data"))

    llm_mode: str = os.getenv("LLM_MODE", "openai")  # demo | openai
    openai_api_key: str = os.getenv(
        "OPENAI_API_KEY", "tp-ca7cb9kv6eb01xsyvvtuyb0mf2p3k27g8ef1c10ln102jb6n"
    )
    openai_base_url: str = os.getenv("OPENAI_BASE_URL", "https://api.deepseek.com/v1")
    model_name: str = os.getenv("MODEL_NAME", "deepseek-flash")
    request_timeout: float = float(os.getenv("LLM_TIMEOUT", "60"))

    # Context / token optimization
    context_token_budget: int = int(os.getenv("CONTEXT_TOKEN_BUDGET", "3500"))
    recent_turns_keep: int = int(os.getenv("RECENT_TURNS_KEEP", "6"))
    history_compress_at: int = int(os.getenv("HISTORY_COMPRESS_AT", "12"))
    max_long_term_memories: int = int(os.getenv("MAX_LONG_TERM_MEMORIES", "40"))
    memory_recall_top_k: int = int(os.getenv("MEMORY_RECALL_TOP_K", "5"))
    fact_sheet_max_chars: int = int(os.getenv("FACT_SHEET_MAX_CHARS", "1800"))

    max_plan_retries: int = int(os.getenv("MAX_PLAN_RETRIES", "2"))
    rate_limit_per_minute: int = int(os.getenv("RATE_LIMIT_PER_MINUTE", "60"))
    cors_origins: str = os.getenv("CORS_ORIGINS", "*")

    demo_seed_enabled: bool = _as_bool(os.getenv("DEMO_SEED_ENABLED", "true"), True)

    @property
    def db_dir(self) -> str:
        return str(Path(self.db_path).parent)

    @property
    def cities_json(self) -> str:
        return str(Path(self.data_dir) / "cities.json")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
