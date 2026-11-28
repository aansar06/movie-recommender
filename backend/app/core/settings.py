"""Application settings, read from environment variables and the repo-root `.env` file.

Every tunable value lives here rather than as a literal in code (plan Section 19).
Later milestones add the TMDB key, recommender weights and so on.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/app/core/settings.py -> parents[3] is the repo root, where `.env` lives.
# A missing file is fine: in CI and on Cloud Run, values come from real env vars.
REPO_ROOT_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT_ENV_FILE,
        env_file_encoding="utf-8",
        # The shared `.env` also holds frontend and Supabase variables; ignore them.
        extra="ignore",
    )

    # Controls development-only behavior later, such as the dev diversity
    # parameter on recommendations (plan Section 11).
    environment: Literal["development", "test", "production"] = "development"

    # Required, with no default: a missing value should fail at startup rather
    # than silently pointing production at a local database.
    database_url: str

    # asyncpg waits 60 seconds by default; a health check should fail fast instead.
    database_connect_timeout_seconds: float = 5.0

    @field_validator("database_url")
    @classmethod
    def use_asyncpg_driver(cls, value: str) -> str:
        """Accept the plain `postgresql://` URL Supabase prints and select asyncpg.

        SQLAlchemy reads the driver from the URL scheme, and its default for
        `postgresql://` is a synchronous driver this project does not install.
        """
        for prefix in ("postgresql://", "postgres://"):
            if value.startswith(prefix):
                return "postgresql+asyncpg://" + value.removeprefix(prefix)
        return value


@lru_cache
def get_settings() -> Settings:
    """Return the process-wide settings, read once."""
    return Settings()
