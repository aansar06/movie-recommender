"""Every error, including the framework's own, uses {"code", "message"} (plan Section 11)."""

import pytest
from fastapi import FastAPI

from app.core.errors import AppError, code_for_status
from app.main import create_app
from tests.conftest import api_client, make_settings

pytestmark = pytest.mark.anyio


def app_with_test_routes() -> FastAPI:
    """The real app plus routes that exist only to trigger errors."""
    app = create_app(make_settings())

    @app.get("/test/needs-int")
    async def needs_int(value: int) -> dict[str, int]:
        return {"value": value}

    @app.get("/test/crash")
    async def crash() -> None:
        raise RuntimeError("secret internal detail")

    @app.get("/test/app-error")
    async def app_error() -> None:
        raise AppError(418, "teapot", "Short and stout.", headers={"X-Extra": "yes"})

    return app


async def test_unknown_route_uses_error_shape() -> None:
    async with api_client() as client:
        response = await client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    assert response.json() == {"code": "not_found", "message": "Not Found"}


async def test_wrong_method_uses_error_shape() -> None:
    async with api_client() as client:
        response = await client.post("/api/v1/health")

    assert response.status_code == 405
    assert response.json()["code"] == "method_not_allowed"


async def test_invalid_input_uses_error_shape_and_names_the_field() -> None:
    async with api_client(app_with_test_routes()) as client:
        response = await client.get("/test/needs-int", params={"value": "abc"})

    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "validation_error"
    assert body["message"].startswith("query.value:")


async def test_unexpected_error_returns_500_without_leaking_details() -> None:
    async with api_client(app_with_test_routes(), raise_app_exceptions=False) as client:
        response = await client.get("/test/crash")

    assert response.status_code == 500
    assert response.json() == {"code": "internal_error", "message": "Something went wrong."}


@pytest.mark.parametrize(
    ("status_code", "expected"),
    [(404, "not_found"), (405, "method_not_allowed"), (503, "service_unavailable")],
)
def test_code_for_status(status_code: int, expected: str) -> None:
    assert code_for_status(status_code) == expected


async def test_app_error_uses_error_shape_and_keeps_its_headers() -> None:
    async with api_client(app_with_test_routes()) as client:
        response = await client.get("/test/app-error")

    assert response.status_code == 418
    assert response.json() == {"code": "teapot", "message": "Short and stout."}
    assert response.headers["X-Extra"] == "yes"
