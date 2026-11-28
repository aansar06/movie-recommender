import pytest

from app.core.settings import Settings


def test_environment_defaults_to_development(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ENVIRONMENT", raising=False)

    # _env_file=None so a developer's local `.env` cannot change the result.
    settings = Settings(_env_file=None)

    assert settings.environment == "development"


def test_environment_is_read_from_env_var(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")

    assert Settings(_env_file=None).environment == "production"


def test_unknown_environment_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "staging")

    with pytest.raises(ValueError):
        Settings(_env_file=None)
