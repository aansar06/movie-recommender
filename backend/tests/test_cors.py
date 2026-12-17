"""CORS: only listed origins, only the methods and headers the API uses (A41)."""

import pytest
from fastapi import FastAPI

from app.main import create_app
from tests.conftest import api_client, make_settings
from tests.tokens import SigningKey, make_token, mocked_jwks

pytestmark = pytest.mark.anyio

ALLOWED = "http://localhost:5173"
OTHER = "https://evil.example"


def app_allowing(*origins: str) -> FastAPI:
    return create_app(make_settings(cors_allowed_origins=list(origins)))


def preflight_headers(
    origin: str, method: str = "GET", headers: str = "authorization"
) -> dict[str, str]:
    return {
        "Origin": origin,
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": headers,
    }


async def test_allowed_origin_gets_cors_header_without_credentials() -> None:
    async with api_client(app_allowing(ALLOWED)) as client:
        response = await client.get("/api/v1/does-not-exist", headers={"Origin": ALLOWED})

    assert response.headers["Access-Control-Allow-Origin"] == ALLOWED
    assert "Access-Control-Allow-Credentials" not in response.headers


async def test_other_origin_gets_no_cors_header() -> None:
    async with api_client(app_allowing(ALLOWED)) as client:
        response = await client.get("/api/v1/does-not-exist", headers={"Origin": OTHER})

    assert "Access-Control-Allow-Origin" not in response.headers


async def test_no_origins_by_default() -> None:
    async with api_client() as client:
        response = await client.get("/api/v1/does-not-exist", headers={"Origin": ALLOWED})

    assert "Access-Control-Allow-Origin" not in response.headers


@pytest.mark.parametrize("method", ["GET", "POST", "PUT", "DELETE"])
async def test_preflight_allows_api_methods_with_authorization(method: str) -> None:
    async with api_client(app_allowing(ALLOWED)) as client:
        response = await client.options(
            "/api/v1/me", headers=preflight_headers(ALLOWED, method, "authorization,content-type")
        )

    assert response.status_code == 200
    assert response.headers["Access-Control-Allow-Origin"] == ALLOWED
    assert set(response.headers["Access-Control-Allow-Methods"].split(", ")) == {
        "GET",
        "POST",
        "PUT",
        "DELETE",
    }


@pytest.mark.parametrize(
    ("origin", "method", "headers"),
    [
        (OTHER, "GET", "authorization"),
        (ALLOWED, "PATCH", "authorization"),
        (ALLOWED, "GET", "x-custom-header"),
    ],
    ids=["foreign-origin", "unlisted-method", "unlisted-header"],
)
async def test_preflight_rejects_anything_unlisted(origin: str, method: str, headers: str) -> None:
    async with api_client(app_allowing(ALLOWED)) as client:
        response = await client.options(
            "/api/v1/me", headers=preflight_headers(origin, method, headers)
        )

    assert response.status_code == 400


async def test_auth_errors_carry_cors_headers_so_the_frontend_can_read_them() -> None:
    # Without CORS headers the browser hides the response, and the frontend
    # could not tell invalid_token from a network failure (A40).
    key = SigningKey("key-1")
    with mocked_jwks(key):
        async with api_client(app_allowing(ALLOWED)) as client:
            response = await client.get(
                "/api/v1/me",
                headers={"Origin": ALLOWED, "Authorization": f"Bearer {make_token(key, aud='x')}"},
            )

    assert response.status_code == 401
    assert response.json()["code"] == "invalid_token"
    assert response.headers["Access-Control-Allow-Origin"] == ALLOWED


async def test_crash_returns_generic_error_with_cors_header() -> None:
    # Regression: the catch-all handler used to run outside the CORS
    # middleware, so the browser hid every 500 behind a CORS failure.
    app = app_allowing(ALLOWED)

    @app.get("/test/crash")
    async def crash() -> None:
        raise RuntimeError("secret internal detail")

    # raise_app_exceptions=False: before the fix, Starlette re-raised the
    # error after responding, which would end the test before the asserts.
    async with api_client(app, raise_app_exceptions=False) as client:
        response = await client.get("/test/crash", headers={"Origin": ALLOWED})

    assert response.status_code == 500
    assert response.json() == {"code": "internal_error", "message": "Something went wrong."}
    assert response.headers["Access-Control-Allow-Origin"] == ALLOWED
