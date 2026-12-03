"""Pytest fixtures for SatBhoomi Score + Raksha API and unit tests."""

from __future__ import annotations

import os
from collections.abc import AsyncGenerator
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession

# Ensure test environment never relies on external secrets.
os.environ.setdefault("JWT_SECRET", "pytest-ephemeral-signing-key-32-bytes-minimum")
os.environ.setdefault("ALLOW_REAL_DATA", "false")

from app.core.config import get_settings
from app.core.database import (
    Base,
    create_engine_and_session,
    get_db,
    install_audit_immutability_triggers,
)
from app.core.security import hash_password
from app.main import create_app
from app.models.entities import User


@pytest_asyncio.fixture()
async def db_setup(tmp_path: Path):
    """Create an isolated SQLite database with WAL, FKs, and audit triggers per test."""
    get_settings.cache_clear()
    db_file = tmp_path / "test_satbhoomi.db"
    db_url = f"sqlite+aiosqlite:///{db_file.as_posix()}"
    engine, session_factory = create_engine_and_session(db_url)

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await install_audit_immutability_triggers(engine)

    async with session_factory() as session:
        admin = User(
            username="admin",
            full_name="Test Admin",
            password_hash=hash_password("Admin@123"),
            role="admin",
            is_active=True,
        )
        officer = User(
            username="officer1",
            full_name="Test Officer",
            password_hash=hash_password("Officer@123"),
            role="officer",
            is_active=True,
        )
        session.add_all([admin, officer])
        await session.commit()

    yield engine, session_factory
    await engine.dispose()


@pytest_asyncio.fixture()
async def db_session(db_setup) -> AsyncGenerator[AsyncSession, None]:
    """Yield an async session bound to the test database."""
    _, session_factory = db_setup
    async with session_factory() as session:
        yield session


@pytest_asyncio.fixture()
async def client(db_setup) -> AsyncGenerator[httpx.AsyncClient, None]:
    """Yield an httpx AsyncClient wired to the FastAPI app with isolated test DB."""
    _, session_factory = db_setup
    app = create_app()

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = _override_get_db
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac
