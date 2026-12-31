"""Real tokens from the local Supabase Auth service, verified against its real JWKS.

The unit tests in tests/test_auth.py cover every rejection rule with tokens we
sign ourselves; these prove the rules accept what Supabase actually issues.
"""

from collections.abc import AsyncIterator

import httpx
import jwt
import pytest

from tests.conftest import api_client
from tests.integration.local_auth import LocalUser, create_confirmed_user, delete_user, local_keys

pytestmark = [pytest.mark.anyio, pytest.mark.integration]


@pytest.fixture
async def user() -> AsyncIterator[LocalUser]:
    async with httpx.AsyncClient(timeout=10) as http:
        user = await create_confirmed_user(http)
        yield user
        await delete_user(http, user.id)


async def test_real_access_token_reaches_me(user: LocalUser) -> None:
    async with api_client() as client:
        response = await client.get(
            "/api/v1/me", headers={"Authorization": f"Bearer {user.access_token}"}
        )

    assert response.status_code == 200, response.text
    assert response.json() == {"user_id": str(user.id), "is_demo": False}


async def test_real_access_token_is_es256_with_the_expected_claims(user: LocalUser) -> None:
    # Guards the assumptions behind A33: if a Supabase upgrade changed the
    # algorithm or claims, this fails with a clear message instead of every
    # sign-in silently returning 401.
    header = jwt.get_unverified_header(user.access_token)
    claims = jwt.decode(user.access_token, options={"verify_signature": False})

    assert header["alg"] == "ES256"
    assert header.get("kid")
    assert claims["role"] == "authenticated"
    assert claims["aud"] == "authenticated"
    assert claims["sub"] == str(user.id)
    assert {"exp", "iat", "iss"} <= claims.keys()


async def test_legacy_hs256_anon_key_is_rejected() -> None:
    # The local stack still issues the old HS256-signed anon key; A33 accepts
    # only ES256, and the anon role is never a signed-in user.
    async with api_client() as client:
        response = await client.get(
            "/api/v1/me", headers={"Authorization": f"Bearer {local_keys().legacy_anon_jwt}"}
        )

    assert response.status_code == 401
    assert response.json()["code"] == "invalid_token"
