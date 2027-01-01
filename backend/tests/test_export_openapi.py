"""The OpenAPI export behind the frontend's generated types (plan Section 21, A38)."""

import json

import pytest

from scripts.export_openapi import openapi_json


def test_export_is_byte_for_byte_stable() -> None:
    # The CI drift check compares generated files, so the same code must always
    # produce the same bytes.
    assert openapi_json() == openapi_json()


def test_export_is_valid_json_ending_in_a_newline() -> None:
    text = openapi_json()

    assert text.endswith("}\n")
    assert json.loads(text)["openapi"].startswith("3.")


def test_export_describes_me_with_the_bearer_scheme() -> None:
    schema = json.loads(openapi_json())

    assert schema["paths"]["/api/v1/me"]["get"]["security"] == [{"HTTPBearer": []}]
    assert schema["components"]["schemas"]["MeResponse"]["required"] == ["user_id", "is_demo"]


def test_export_does_not_need_a_configured_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    # CI and fresh clones run it with no `.env` and no database.
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)

    assert "/api/v1/health" in json.loads(openapi_json())["paths"]
