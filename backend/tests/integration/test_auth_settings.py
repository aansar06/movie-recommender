"""The running local Auth service enforces the settings in A46.

No email is sent: users are created through the admin API (A36) and the
redirect checks use a link with a made-up token, which Auth rejects before
redirecting. So CI still does not need the test inbox (A35).
"""

from collections.abc import AsyncIterator
from uuid import UUID

import httpx
import pytest

from tests.conftest import LOCAL_SUPABASE_URL
from tests.integration.local_auth import (
    TEST_PASSWORD,
    create_confirmed_user,
    delete_user,
    local_keys,
)

pytestmark = [pytest.mark.anyio, pytest.mark.integration]

AUTH = f"{LOCAL_SUPABASE_URL}/auth/v1"
SITE_URL = "http://localhost:5173"


@pytest.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient(timeout=10) as client:
        yield client


async def create_user(http: httpx.AsyncClient, password: str) -> httpx.Response:
    return await http.post(
        f"{AUTH}/admin/users",
        headers={"apikey": local_keys().secret},
        json={"email": "settings-probe@example.com", "password": password, "email_confirm": True},
    )


async def test_email_confirmation_is_required(http: httpx.AsyncClient) -> None:
    settings = (await http.get(f"{AUTH}/settings")).json()

    assert settings["mailer_autoconfirm"] is False


async def test_seven_character_password_is_rejected(http: httpx.AsyncClient) -> None:
    response = await create_user(http, "1234567")

    assert response.status_code == 422
    assert response.json()["error_code"] == "weak_password"


async def test_eight_character_password_without_symbols_is_accepted(
    http: httpx.AsyncClient,
) -> None:
    response = await create_user(http, "abcdefgh")

    assert response.status_code == 200, response.text
    await delete_user(http, UUID(response.json()["id"]))


async def redirect_after_bad_link(http: httpx.AsyncClient, redirect_to: str) -> str:
    """Where Auth sends the browser after rejecting a link that asked for redirect_to."""
    response = await http.get(
        f"{AUTH}/verify",
        params={"type": "signup", "token": "not-a-real-token", "redirect_to": redirect_to},
    )
    assert response.is_redirect
    return response.headers["location"].split("#")[0].split("?")[0]


@pytest.mark.parametrize(
    "callback", ["http://localhost:5173/auth/callback", "http://127.0.0.1:5173/auth/callback"]
)
async def test_auth_callback_is_an_allowed_redirect(http: httpx.AsyncClient, callback: str) -> None:
    assert await redirect_after_bad_link(http, callback) == callback


async def test_other_sites_are_not_allowed_redirects(http: httpx.AsyncClient) -> None:
    # Auth ignores the requested URL and falls back to the site URL.
    landed = await redirect_after_bad_link(http, "https://evil.example/auth/callback")

    assert landed.rstrip("/") == SITE_URL


async def test_a_password_session_cannot_change_the_password_without_it(
    http: httpx.AsyncClient,
) -> None:
    """require_current_password is on (A53): only link sessions are exempt."""
    user = await create_confirmed_user(http)
    headers = {"apikey": local_keys().publishable, "Authorization": f"Bearer {user.access_token}"}
    try:
        refused = await http.put(
            f"{AUTH}/user", headers=headers, json={"password": "changed-pass-1"}
        )
        allowed = await http.put(
            f"{AUTH}/user",
            headers=headers,
            json={"password": "changed-pass-1", "current_password": TEST_PASSWORD},
        )
    finally:
        await delete_user(http, user.id)

    assert refused.status_code == 400, refused.text
    assert refused.json()["error_code"] == "current_password_required"
    assert allowed.status_code == 200, allowed.text
