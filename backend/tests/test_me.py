"""GET /api/v1/me: the user comes from the verified token only (plan Section 11)."""

import pytest

from tests.conftest import api_client
from tests.tokens import USER_ID, SigningKey, make_token, mocked_jwks

pytestmark = pytest.mark.anyio


async def test_me_returns_the_token_user() -> None:
    key = SigningKey("key-1")
    with mocked_jwks(key):
        async with api_client() as client:
            response = await client.get(
                "/api/v1/me", headers={"Authorization": f"Bearer {make_token(key)}"}
            )

    assert response.status_code == 200
    assert response.json() == {"user_id": str(USER_ID)}


async def test_me_without_a_token_is_not_authenticated() -> None:
    with mocked_jwks(SigningKey("key-1")):
        async with api_client() as client:
            response = await client.get("/api/v1/me")

    assert response.status_code == 401
    assert response.json()["code"] == "not_authenticated"
    assert response.headers["WWW-Authenticate"] == "Bearer"


async def test_me_with_an_invalid_token_is_rejected() -> None:
    key = SigningKey("key-1")
    with mocked_jwks(key):
        async with api_client() as client:
            response = await client.get(
                "/api/v1/me",
                headers={"Authorization": f"Bearer {make_token(key, role='anon')}"},
            )

    assert response.status_code == 401
    assert response.json()["code"] == "invalid_token"


async def test_me_ignores_a_user_id_in_the_query_string() -> None:
    # The user id comes from the token, never from the URL (CLAUDE.md conventions).
    key = SigningKey("key-1")
    with mocked_jwks(key):
        async with api_client() as client:
            response = await client.get(
                "/api/v1/me",
                params={"user_id": "00000000-0000-4000-8000-000000000000"},
                headers={"Authorization": f"Bearer {make_token(key)}"},
            )

    assert response.json() == {"user_id": str(USER_ID)}


async def test_me_documents_the_bearer_scheme_in_openapi() -> None:
    async with api_client() as client:
        schema = (await client.get("/openapi.json")).json()

    assert schema["components"]["securitySchemes"]["HTTPBearer"] == {
        "type": "http",
        "scheme": "bearer",
    }
    assert schema["paths"]["/api/v1/me"]["get"]["security"] == [{"HTTPBearer": []}]
