from typing import Any

import pytest
from pydantic import ValidationError

from app.core.settings import REPO_ROOT_ENV_FILE, Settings

LOCAL_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
SUPABASE_URL = "http://127.0.0.1:54321"
# Any: unpacked into Settings, whose keyword arguments have many types.
REQUIRED: dict[str, Any] = {"database_url": LOCAL_URL, "supabase_url": SUPABASE_URL}


@pytest.fixture(autouse=True)
def clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """Start each test with none of the settings' variables set."""
    for name in Settings.model_fields:
        monkeypatch.delenv(name.upper(), raising=False)


def test_environment_defaults_to_development() -> None:
    # _env_file=None so a developer's local `.env` cannot change the result.
    settings = Settings(_env_file=None, **REQUIRED)

    assert settings.environment == "development"


def test_values_are_read_from_env_vars(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("DATABASE_URL", LOCAL_URL)
    monkeypatch.setenv("SUPABASE_URL", SUPABASE_URL)

    settings = Settings(_env_file=None)

    assert settings.environment == "production"
    assert settings.database_url.endswith("@127.0.0.1:54322/postgres")


def test_unknown_environment_is_rejected() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, environment="staging", **REQUIRED)


@pytest.mark.parametrize("name", ["database_url", "supabase_url"])
def test_required_settings_have_no_default(name: str) -> None:
    values = {key: value for key, value in REQUIRED.items() if key != name}

    with pytest.raises(ValidationError) as excinfo:
        Settings(_env_file=None, **values)

    assert [error["loc"] for error in excinfo.value.errors()] == [(name,)]


@pytest.mark.parametrize(
    "url",
    [
        "postgresql://u:p@host:5432/db",
        "postgres://u:p@host:5432/db",
        "postgresql+asyncpg://u:p@host:5432/db",
    ],
)
def test_database_url_always_uses_asyncpg(url: str) -> None:
    settings = Settings(_env_file=None, supabase_url=SUPABASE_URL, database_url=url)

    assert settings.database_url == "postgresql+asyncpg://u:p@host:5432/db"


def test_env_example_lists_every_required_setting() -> None:
    """A fresh clone is set up by copying `.env.example` (plan Section 17).

    A required setting missing from it would only surface as a startup error.
    """
    env_example = REPO_ROOT_ENV_FILE.with_name(".env.example").read_text(encoding="utf-8")
    listed = {
        line.split("=", 1)[0].strip()
        for line in env_example.splitlines()
        if "=" in line and not line.lstrip().startswith("#")
    }
    required = {
        name.upper() for name, field in Settings.model_fields.items() if field.is_required()
    }

    assert required, "expected at least one required setting"
    assert required <= listed, f"missing from .env.example: {sorted(required - listed)}"


@pytest.mark.parametrize("url", ["http://127.0.0.1:54321", "http://127.0.0.1:54321/"])
def test_issuer_and_jwks_url_derive_from_supabase_url(url: str) -> None:
    settings = Settings(_env_file=None, database_url=LOCAL_URL, supabase_url=url)

    assert settings.jwt_issuer == "http://127.0.0.1:54321/auth/v1"
    assert settings.jwks_url == "http://127.0.0.1:54321/auth/v1/.well-known/jwks.json"


def test_only_es256_is_allowed_by_default() -> None:
    assert Settings(_env_file=None, **REQUIRED).jwt_allowed_algorithms == ["ES256"]


@pytest.mark.parametrize("algorithms", [["none"], ["HS256"], ["ES256", "hs512"], []])
def test_unsafe_algorithms_cannot_be_configured(algorithms: list[str]) -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, jwt_allowed_algorithms=algorithms, **REQUIRED)


def test_cors_origins_default_to_none() -> None:
    assert Settings(_env_file=None, **REQUIRED).cors_allowed_origins == []


def test_cors_origins_are_read_as_a_json_list(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(
        "CORS_ALLOWED_ORIGINS", '["http://localhost:5173/", "http://127.0.0.1:5173"]'
    )

    settings = Settings(_env_file=None, **REQUIRED)

    # Trailing slash removed: a browser's Origin header never has one.
    assert settings.cors_allowed_origins == ["http://localhost:5173", "http://127.0.0.1:5173"]


def test_cors_wildcard_is_rejected() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, cors_allowed_origins=["*"], **REQUIRED)


def test_blank_values_copied_from_env_example_mean_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "")
    monkeypatch.setenv("ENVIRONMENT", "")

    settings = Settings(_env_file=None, **REQUIRED)

    assert settings.cors_allowed_origins == []
    assert settings.environment == "development"
