"""Application settings, read from environment variables and the repo-root `.env` file.

Every tunable value lives here rather than as a literal in code (plan Section 19).
Later milestones add the TMDB key, recommender weights and so on.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal
from uuid import UUID

from pydantic import SecretStr, field_validator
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
        # A blank line copied from `.env.example` (e.g. `CORS_ALLOWED_ORIGINS=`)
        # means "not set": use the default, or fail if the setting is required.
        env_ignore_empty=True,
    )

    # Controls development-only behavior later, such as the dev diversity
    # parameter on recommendations (plan Section 11).
    environment: Literal["development", "test", "production"] = "development"

    # Required, with no default: a missing value should fail at startup rather
    # than silently pointing production at a local database.
    database_url: str

    # asyncpg waits 60 seconds by default; a health check should fail fast instead.
    database_connect_timeout_seconds: float = 5.0

    # Supabase project URL, e.g. http://127.0.0.1:54321 locally. Required: the
    # token issuer and the signing-key URL are derived from it, so they cannot
    # drift apart (plan Section 11, A33).
    supabase_url: str

    # Access-token verification (plan Section 21, A32-A34).
    # Only these algorithms are accepted; the token header never chooses one.
    jwt_allowed_algorithms: list[str] = ["ES256"]
    jwt_audience: str = "authenticated"
    # Tolerated clock difference between Supabase Auth and this server.
    jwt_leeway_seconds: float = 30.0
    # How long fetched signing keys are used before they are refreshed.
    jwks_cache_seconds: float = 600.0
    # Minimum gap between signing-key fetches, so tokens with made-up key ids
    # (or an Auth outage) cannot make the API hammer the Auth service.
    jwks_min_refetch_seconds: float = 30.0
    jwks_fetch_timeout_seconds: float = 5.0

    # Browser origins allowed to call the API (plan Section 11, A41). Empty by
    # default, so a missing setting blocks cross-origin calls rather than opening
    # them. In `.env`, a JSON list: ["http://localhost:5173"].
    cors_allowed_origins: list[str] = []

    # Supabase's secret key (sb_secret_...), for Auth's admin API: email sign-up
    # (A52), and later the demo account and account deletion (plan Section 13).
    # Optional so the API still starts without it; the endpoints that need it
    # answer 503 instead. SecretStr keeps it out of logs and reprs.
    supabase_secret_key: SecretStr | None = None
    auth_admin_timeout_seconds: float = 5.0

    # POST /auth/signup (A52). Limits are counted in memory per instance, so
    # they reset when an instance restarts; this is accepted.
    signup_limit_per_ip: int = 20
    signup_limit_per_email: int = 5
    signup_limit_window_seconds: float = 3600.0
    # Creating an account is slower than finding an existing one (about 80 ms
    # against 5 ms locally, measured 2026-12-20), so every answer waits until
    # at least this long has passed. Tune against the hosted project (M9).
    signup_min_response_seconds: float = 0.5

    # The demo account (A56). A fixed id rather than a lookup by email, because
    # a demo user could change the email; POST /demo/session creates the
    # account with this id if it is missing. example.com receives no mail.
    demo_user_id: UUID = UUID("00000000-0000-4000-a000-00000000de30")
    demo_email: str = "demo@example.com"
    # Per IP, in memory per instance like the sign-up limits (A52, A56).
    demo_limit_per_ip: int = 20
    demo_limit_window_seconds: float = 3600.0
    # Clicks take turns (A56); a click waits this long for the one before it,
    # then answers 503 rather than holding the request open.
    demo_lock_wait_seconds: float = 10.0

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

    @field_validator("supabase_url")
    @classmethod
    def strip_trailing_slash(cls, value: str) -> str:
        return value.rstrip("/")

    @field_validator("jwt_allowed_algorithms")
    @classmethod
    def only_asymmetric_algorithms(cls, value: list[str]) -> list[str]:
        """Refuse "none" and shared-secret (HS*) algorithms even if configured.

        Supabase's signing keys are public, so accepting HS256 would let anyone
        who has the public key forge tokens (the classic algorithm-confusion attack).
        """
        if not value:
            raise ValueError("at least one algorithm is required")
        unsafe = [alg for alg in value if alg.lower() == "none" or alg.upper().startswith("HS")]
        if unsafe:
            raise ValueError(f"only asymmetric algorithms are allowed, got {unsafe}")
        return value

    @field_validator("cors_allowed_origins")
    @classmethod
    def exact_origins_only(cls, value: list[str]) -> list[str]:
        """Origins are compared exactly, so normalise and refuse the wildcard.

        A browser's Origin header never ends in "/", so "http://localhost:5173/"
        would silently match nothing. "*" would allow every site.
        """
        if "*" in value:
            raise ValueError('"*" is not allowed; list each origin')
        return [origin.rstrip("/") for origin in value]

    @property
    def jwt_issuer(self) -> str:
        """The `iss` claim Supabase Auth puts in its access tokens."""
        return f"{self.supabase_url}/auth/v1"

    @property
    def jwks_url(self) -> str:
        """Where Supabase Auth publishes its public signing keys."""
        return f"{self.jwt_issuer}/.well-known/jwks.json"


@lru_cache
def get_settings() -> Settings:
    """Return the process-wide settings, read once."""
    return Settings()
