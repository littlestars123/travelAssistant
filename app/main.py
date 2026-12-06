"""FastAPI application entry."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes import router
from app.config import get_settings
from app.data.cities import load_cities
from app.db import Database

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("travel-assistant")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    Path(settings.db_dir).mkdir(parents=True, exist_ok=True)
    # 参考项目 seed：启动时导入城市/酒店/文化数据
    try:
        from app.services.importer import import_cities_to_file

        report = import_cities_to_file()
        logger.info("data import: %s", report)
    except Exception as exc:  # noqa: BLE001
        logger.warning("data import skipped: %s", exc)
    db = Database(settings.db_path)
    db.init_db()
    app.state.db = db
    load_cities(force=True)
    logger.info("Travel Assistant started: db=%s", settings.db_path)
    yield
    db.close()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Travel Assistant · LangGraph Agent",
        version="2.0.0",
        lifespan=lifespan,
    )
    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()] or ["*"]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=origins != ["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router, prefix="/api")

    frontend = Path(settings.frontend_dir)
    if (frontend / "assets").exists():
        app.mount("/assets", StaticFiles(directory=frontend / "assets"), name="assets")

    @app.get("/")
    async def index():
        index_path = frontend / "index.html"
        if index_path.exists():
            return FileResponse(index_path)
        return {"message": "Travel Assistant API", "docs": "/docs"}

    @app.get("/share/{token}")
    async def share_page(token: str):
        share_path = frontend / "share.html"
        if share_path.exists():
            return FileResponse(share_path)
        return {"token": token, "detail": "share page missing"}

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    s = get_settings()
    uvicorn.run("app.main:app", host=s.host, port=s.port, reload=False)
