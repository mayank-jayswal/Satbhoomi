"""FastAPI application factory for SatBhoomi Score + Raksha."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1 import assessments, audit, auth, plots, raksha
from app.core.config import get_settings
from app.core.database import install_audit_immutability_triggers


def _configure_logging() -> None:
    settings = get_settings()
    logging.basicConfig(
        level=getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO),
        format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize logging and enforce SQLite audit immutability triggers at startup."""
    _configure_logging()
    await install_audit_immutability_triggers()
    yield


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    settings = get_settings()
    app = FastAPI(
        title=settings.APP_NAME,
        version="2.0.0",
        description=(
            "Explainable satellite-assisted agricultural credit decision-support prototype "
            "for Rabi wheat in Anand district, Gujarat. Decision-support only — never issues "
            "automated loan approval, rejection, or recovery actions."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:8501",
            "http://127.0.0.1:8501",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health", tags=["health"])
    async def health_check() -> dict[str, str | bool]:
        return {
            "status": "ok",
            "app": settings.APP_NAME,
            "allow_real_data": settings.ALLOW_REAL_DATA,
            "model_version": "satbhoomi-rules-v2.0-relative-20261114",
        }

    api_prefix = "/api/v1"
    app.include_router(auth.router, prefix=api_prefix)
    app.include_router(plots.router, prefix=api_prefix)
    app.include_router(assessments.router, prefix=api_prefix)
    app.include_router(raksha.router, prefix=api_prefix)
    app.include_router(audit.router, prefix=api_prefix)

    # Serve compiled React SPA from frontend/dist when present.
    dist_dir = Path(__file__).resolve().parents[1] / "frontend" / "dist"
    assets_dir = dist_dir / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/", include_in_schema=False)
    async def serve_spa_root():
        index_file = dist_dir / "index.html"
        if index_file.exists():
            return FileResponse(str(index_file))
        return {
            "app": settings.APP_NAME,
            "docs": "/docs",
            "health": "/health",
            "notice": "Frontend bundle not built yet. Run `npm run build` in frontend/ or start Vite dev server.",
        }

    return app


app = create_app()
