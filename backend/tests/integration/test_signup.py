"""Email sign-up against the running local Auth service (plan Section 21, A52).

The first two tests are the guard A52 asks for: if the before-user-created
hook were ever missing (from the migration or config.toml), public email
sign-up would reopen and these would fail. CI's `supabase start` loads both.

No email is sent: the rejected requests stop before Auth sends anything, and
the endpoint's admin-API call sends none. So CI still needs no test inbox (A35).
"""

import json
from collections.abc import AsyncIterator
from typing import Any
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text

from app.db.session import create_engine
from app.main import create_app
from tests.conftest import LOCAL_SUPABASE_URL, api_client, make_settings
from tests.integration.local_auth import local_keys

pytestmark = [pytest.mark.anyio, pytest.mark.integration]

AUTH = f"{LOCAL_SUPABASE_URL}/auth/v1"


@pytest.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient(timeout=10) as client:
        yield client


def new_email() -> str:
    return f"signup-{uuid4()}@example.com"


async def find_user(http: httpx.AsyncClient, email: str) -> dict[str, Any] | None:
    """The user with this email, through the admin API (it has no email filter)."""
    response = await http.get(
        f"{AUTH}/admin/users",
        params={"per_page": 1000},
        headers={"apikey": local_keys().secret},
    )
    response.raise_for_status()
    return next((u for u in response.json()["users"] if u["email"] == email), None)


async def delete(http: httpx.AsyncClient, user: dict[str, Any]) -> None:
    response = await http.delete(
        f"{AUTH}/admin/users/{user['id']}", headers={"apikey": local_keys().secret}
    )
    response.raise_for_status()


async def test_public_signup_with_a_password_is_rejected(http: httpx.AsyncClient) -> None:
    email = new_email()
    response = await http.post(
        f"{AUTH}/signup",
        headers={"apikey": local_keys().publishable},
        json={"email": email, "password": "planted-password-1"},
    )

    assert response.status_code == 403, response.text
    assert await find_user(http, email) is None


async def test_public_email_only_signup_is_rejected(http: httpx.AsyncClient) -> None:
    email = new_email()
    response = await http.post(
        f"{AUTH}/otp",
        headers={"apikey": local_keys().publishable},
        json={"email": email, "create_user": True},
    )

    assert response.status_code == 403, response.text
    assert await find_user(http, email) is None


async def test_the_endpoint_creates_a_confirmed_account_once(http: httpx.AsyncClient) -> None:
    app = create_app(
        make_settings(supabase_secret_key=local_keys().secret, signup_min_response_seconds=0)
    )
    email = new_email()

    async with api_client(app) as client:
        first = await client.post("/api/v1/auth/signup", json={"email": email})
        again = await client.post("/api/v1/auth/signup", json={"email": email})

    assert (first.status_code, again.status_code) == (204, 204)
    user = await find_user(http, email)
    assert user is not None
    try:
        # Confirmed means "created through our API" (A52).
        assert user["email_confirmed_at"] is not None
        assert user["app_metadata"]["provider"] == "email"
    finally:
        await delete(http, user)


@pytest.mark.parametrize(
    ("provider", "allowed"),
    [("google", True), ("email", False)],
)
async def test_the_hook_lets_google_sign_ups_through(provider: str, allowed: bool) -> None:
    # A52: the hook closes public email sign-up only. Google sign-ups reach it
    # with the provider "google" (checked live 2026-12-30) and must pass.
    event = {"user": {"email": "hook-probe@example.com", "app_metadata": {"provider": provider}}}
    engine = create_engine(make_settings())
    try:
        async with engine.connect() as connection:
            result = await connection.scalar(
                text("select private.before_user_created(cast(:event as jsonb))"),
                {"event": json.dumps(event)},
            )
    finally:
        await engine.dispose()

    assert (result == {}) is allowed, result
