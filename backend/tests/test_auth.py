"""Access-token verification through the FastAPI dependency (plan Section 21, A33, A34).

A test-only route stands in for protected endpoints; the JWKS is mocked with
respx, so no Auth service is needed.
"""

import base64
import hashlib
import hmac
import json
import logging
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx
import jwt
import pytest
import respx
from cryptography.hazmat.primitives import serialization
from fastapi import FastAPI

from app.core.auth import CurrentUserDep
from app.main import create_app
from tests.conftest import api_client, make_settings
from tests.tokens import JWKS_URL, USER_ID, SigningKey, claims, jwks, make_token

pytestmark = pytest.mark.anyio

LEEWAY_SECONDS = 30


def make_app() -> FastAPI:
    app = create_app(make_settings(jwt_leeway_seconds=LEEWAY_SECONDS))

    @app.get("/test/protected")
    async def protected(user: CurrentUserDep) -> dict[str, str]:
        return {"user_id": str(user.id)}

    return app


@pytest.fixture
def key() -> SigningKey:
    return SigningKey("key-1")


@pytest.fixture
async def client(key: SigningKey) -> AsyncIterator[httpx.AsyncClient]:
    # The JWKS route is mocked for every test; assert_all_called=False because
    # requests rejected before the key lookup never fetch it.
    with respx.mock(assert_all_called=False) as mock:
        mock.get(JWKS_URL).respond(json=jwks(key))
        async with api_client(make_app()) as client:
            yield client


async def get_protected(client: httpx.AsyncClient, token: str) -> httpx.Response:
    return await client.get("/test/protected", headers={"Authorization": f"Bearer {token}"})


def assert_rejected(response: httpx.Response, code: str = "invalid_token") -> None:
    assert response.status_code == 401
    assert response.json()["code"] == code
    assert response.headers["WWW-Authenticate"] == "Bearer"


def unsigned_token(header: dict[str, Any], payload: dict[str, Any]) -> str:
    def part(data: dict[str, Any]) -> str:
        raw = json.dumps(data).encode()
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

    return f"{part(header)}.{part(payload)}."


# --- Accepted -----------------------------------------------------------------


async def test_valid_token_yields_the_user(client: httpx.AsyncClient, key: SigningKey) -> None:
    response = await get_protected(client, make_token(key))

    assert response.status_code == 200
    assert response.json() == {"user_id": str(USER_ID)}


async def test_bearer_scheme_is_case_insensitive(
    client: httpx.AsyncClient, key: SigningKey
) -> None:
    response = await client.get(
        "/test/protected", headers={"Authorization": f"bearer {make_token(key)}"}
    )

    assert response.status_code == 200


async def test_expired_token_is_accepted_within_leeway(
    client: httpx.AsyncClient, key: SigningKey
) -> None:
    expired_just_now = int(time.time()) - LEEWAY_SECONDS // 2

    response = await get_protected(client, make_token(key, exp=expired_just_now))

    assert response.status_code == 200


# --- No bearer token: 401 not_authenticated -------------------------------------


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": "Basic dXNlcjpwYXNz"},
        {"Authorization": "Token abc"},
        {"Authorization": "Bearer"},
        {"Authorization": "Bearer "},
    ],
    ids=["missing", "basic-scheme", "other-scheme", "bearer-without-token", "bearer-empty"],
)
async def test_no_bearer_token_is_not_authenticated(
    client: httpx.AsyncClient, headers: dict[str, str]
) -> None:
    response = await client.get("/test/protected", headers=headers)

    assert_rejected(response, "not_authenticated")
    assert response.json()["message"]


# --- Bad tokens: 401 invalid_token ----------------------------------------------


async def test_malformed_token_is_rejected(client: httpx.AsyncClient) -> None:
    assert_rejected(await get_protected(client, "not-a-jwt"))


async def test_expired_token_is_rejected(client: httpx.AsyncClient, key: SigningKey) -> None:
    expired = int(time.time()) - LEEWAY_SECONDS - 60

    assert_rejected(await get_protected(client, make_token(key, exp=expired)))


async def test_token_issued_in_the_future_is_rejected(
    client: httpx.AsyncClient, key: SigningKey
) -> None:
    future = int(time.time()) + LEEWAY_SECONDS + 60

    assert_rejected(await get_protected(client, make_token(key, iat=future)))


@pytest.mark.parametrize("claim", ["exp", "iat", "sub", "aud", "iss"])
async def test_token_missing_a_required_claim_is_rejected(
    client: httpx.AsyncClient, key: SigningKey, claim: str
) -> None:
    assert_rejected(await get_protected(client, make_token(key, **{claim: None})))


@pytest.mark.parametrize(
    "overrides",
    [
        {"aud": "something-else"},
        {"iss": "https://attacker.example/auth/v1"},
        {"role": "anon"},
        {"role": "service_role"},
        {"role": None},
        {"sub": "not-a-uuid"},
    ],
    ids=["wrong-aud", "wrong-iss", "anon-role", "service-role", "no-role", "sub-not-uuid"],
)
async def test_token_with_wrong_claims_is_rejected(
    client: httpx.AsyncClient, key: SigningKey, overrides: dict[str, Any]
) -> None:
    assert_rejected(await get_protected(client, make_token(key, **overrides)))


async def test_token_signed_by_another_key_is_rejected(
    client: httpx.AsyncClient, key: SigningKey
) -> None:
    impostor = SigningKey("impostor")

    # Signed with a different private key but claiming the real key's id.
    assert_rejected(await get_protected(client, make_token(impostor, kid=key.kid)))


async def test_tampered_payload_is_rejected(client: httpx.AsyncClient, key: SigningKey) -> None:
    header, _, signature = make_token(key).split(".")
    forged_payload = unsigned_token({}, claims(sub="00000000-0000-4000-8000-000000000000"))
    forged_payload = forged_payload.split(".")[1]

    assert_rejected(await get_protected(client, f"{header}.{forged_payload}.{signature}"))


async def test_alg_none_token_is_rejected(client: httpx.AsyncClient, key: SigningKey) -> None:
    token = unsigned_token({"alg": "none", "typ": "JWT", "kid": key.kid}, claims())

    assert_rejected(await get_protected(client, token))


async def test_hs256_token_signed_with_the_public_key_is_rejected(
    client: httpx.AsyncClient, key: SigningKey
) -> None:
    # The algorithm-confusion attack: use the *public* key, which anyone can
    # download, as an HMAC secret and hope the server lets the header pick HS256.
    public_pem = key.private_key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    # Built by hand: PyJWT itself refuses to sign HS256 with a PEM key.
    signing_input = unsigned_token({"alg": "HS256", "typ": "JWT", "kid": key.kid}, claims())
    signing_input = signing_input.rstrip(".")
    digest = hmac.new(public_pem, signing_input.encode(), hashlib.sha256).digest()
    signature = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    token = f"{signing_input}.{signature}"

    assert_rejected(await get_protected(client, token))


async def test_disallowed_algorithm_never_triggers_a_key_fetch(key: SigningKey) -> None:
    with respx.mock(assert_all_called=False) as mock:
        route = mock.get(JWKS_URL).respond(json=jwks(key))
        async with api_client(make_app()) as client:
            token = unsigned_token({"alg": "none", "kid": "made-up"}, claims())
            assert_rejected(await get_protected(client, token))

    assert route.call_count == 0


async def test_token_without_kid_is_rejected(client: httpx.AsyncClient, key: SigningKey) -> None:
    token = jwt.encode(claims(), key.private_key, algorithm="ES256")

    assert_rejected(await get_protected(client, token))


async def test_unknown_kid_is_rejected(client: httpx.AsyncClient, key: SigningKey) -> None:
    stranger = SigningKey("not-published")

    assert_rejected(await get_protected(client, make_token(stranger)))


# --- Auth service down: 503 auth_unavailable -------------------------------------


async def test_no_signing_keys_is_auth_unavailable(key: SigningKey) -> None:
    with respx.mock:
        respx.get(JWKS_URL).mock(side_effect=httpx.ConnectError("Auth is down"))
        async with api_client(make_app()) as client:
            response = await get_protected(client, make_token(key))

    assert response.status_code == 503
    assert response.json()["code"] == "auth_unavailable"
    assert "WWW-Authenticate" not in response.headers


# --- Tokens never appear in logs ---------------------------------------------------


async def test_tokens_are_never_logged(
    client: httpx.AsyncClient, key: SigningKey, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    tokens = [
        make_token(key),
        make_token(key, aud="wrong"),
        make_token(SigningKey("not-published")),
        "not-a-jwt-but-still-secret",
    ]

    for token in tokens:
        await get_protected(client, token)

    logged = "\n".join(record.getMessage() for record in caplog.records)
    assert "Rejected access token" in logged  # rejections are logged...
    for token in tokens:
        assert token not in logged  # ...but never the token itself
        assert token.split(".")[-1] not in logged  # nor its signature
