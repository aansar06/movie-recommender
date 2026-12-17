"""The OpenAPI schema describes the error bodies the API really returns.

The frontend's types are generated from this schema (A38), so a schema that
documented FastAPI's default {"detail": [...]} body, or no errors at all, would
give the frontend wrong types for every failure.
"""

from typing import Any

import pytest
from fastapi import FastAPI

from app.main import create_app
from app.schemas.errors import ErrorResponse
from tests.conftest import UNREACHABLE_DATABASE_URL, api_client, make_settings

pytestmark = pytest.mark.anyio

ERROR_REF = "#/components/schemas/ErrorResponse"


def app_with_query_param_route() -> FastAPI:
    app = create_app(make_settings())

    @app.get("/test/needs-int")
    async def needs_int(value: int) -> dict[str, int]:
        return {"value": value}

    return app


def documented_responses(schema: dict[str, Any], path: str) -> dict[str, Any]:
    responses: dict[str, Any] = schema["paths"][path]["get"]["responses"]
    return responses


def schema_ref(response: dict[str, Any]) -> str:
    ref: str = response["content"]["application/json"]["schema"]["$ref"]
    return ref


def test_every_documented_error_uses_the_error_shape() -> None:
    # Covers future routes too: any non-2xx response must be ErrorResponse.
    schema = create_app(make_settings()).openapi()

    for path, operations in schema["paths"].items():
        for method, operation in operations.items():
            for status, response in operation["responses"].items():
                if not status.startswith("2"):
                    assert schema_ref(response) == ERROR_REF, f"{method.upper()} {path} {status}"


def test_error_shape_is_code_and_message() -> None:
    error_schema = create_app(make_settings()).openapi()["components"]["schemas"]["ErrorResponse"]

    assert error_schema["required"] == ["code", "message"]
    assert set(error_schema["properties"]) == {"code", "message"}


@pytest.mark.parametrize(
    ("path", "statuses"),
    [("/api/v1/me", {"200", "401", "500", "503"}), ("/api/v1/health", {"200", "500", "503"})],
)
def test_routes_document_the_errors_they_return(path: str, statuses: set[str]) -> None:
    schema = create_app(make_settings()).openapi()

    assert set(documented_responses(schema, path)) == statuses


def test_validation_errors_are_documented_in_our_shape() -> None:
    schema = app_with_query_param_route().openapi()

    assert schema_ref(documented_responses(schema, "/test/needs-int")["422"]) == ERROR_REF
    # FastAPI's own {"detail": [...]} models are gone, not just unused.
    assert "HTTPValidationError" not in schema["components"]["schemas"]
    assert "ValidationError" not in schema["components"]["schemas"]


# --- What the API really returns matches what it documents -----------------------


def assert_error_shape(body: Any, code: str) -> None:
    assert set(body) == {"code", "message"}
    assert ErrorResponse.model_validate(body).code == code


async def test_real_401_matches_the_documented_shape() -> None:
    async with api_client() as client:
        response = await client.get("/api/v1/me")

    assert response.status_code == 401
    assert_error_shape(response.json(), "not_authenticated")


async def test_real_422_matches_the_documented_shape() -> None:
    async with api_client(app_with_query_param_route()) as client:
        response = await client.get("/test/needs-int", params={"value": "not-a-number"})

    assert response.status_code == 422
    assert_error_shape(response.json(), "validation_error")


async def test_real_503_matches_the_documented_shape() -> None:
    app = create_app(make_settings(UNREACHABLE_DATABASE_URL))
    async with api_client(app) as client:
        response = await client.get("/api/v1/health")

    assert response.status_code == 503
    assert_error_shape(response.json(), "database_unavailable")


async def test_real_500_matches_the_documented_shape() -> None:
    app = create_app(make_settings())

    @app.get("/test/crash")
    async def crash() -> None:
        raise RuntimeError("boom")

    async with api_client(app, raise_app_exceptions=False) as client:
        response = await client.get("/test/crash")

    assert response.status_code == 500
    assert_error_shape(response.json(), "internal_error")
