"""Application settings loaded from environment variables and .env files."""

from __future__ import annotations

import logging
import secrets
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Centralized runtime settings for SatBhoomi Score + Raksha."""

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "SatBhoomi Score + Raksha"
    ENVIRONMENT: str = "development"
    LOG_LEVEL: str = "INFO"

    DATABASE_URL: str = f"sqlite+aiosqlite:///{(BASE_DIR / 'satbhoomi.db').as_posix()}"

    # Ephemeral fallback avoids hard-coded secrets if JWT_SECRET is omitted in local dev.
    JWT_SECRET: str = Field(
        default_factory=lambda: secrets.token_urlsafe(32),
        description="HMAC signing key for HS256 JWT access tokens.",
    )
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30

    MAX_FAILED_LOGIN_ATTEMPTS: int = 5
    LOCKOUT_DURATION_MINUTES: int = 15

    # When False, real farmer identifiers / PII are rejected by Pydantic validators.
    ALLOW_REAL_DATA: bool = False

    STAC_CACHE_DIR: Path = BASE_DIR / "cache" / "stac"
    WEATHER_CACHE_DIR: Path = BASE_DIR / "cache" / "weather"
    DATA_DIR: Path = BASE_DIR / "app" / "data"


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    settings = Settings()
    settings.STAC_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    settings.WEATHER_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    return settings
