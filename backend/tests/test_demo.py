"""POST /api/v1/demo/session (plan Section 13; Section 21, A56), with Supabase
Auth mocked and the database lock replaced by a fake that records its calls."""

import json
import logging
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from typing import Any
from uuid import UUID

import httpx
import pytest
import respx
from fastapi import FastAPI

from app.main import create_app
from app.repositories.demo_lock import DemoDatabaseUnavailableError, DemoTurnBusyError
from tests.conftest import LOCAL_SUPABASE_URL, api_client, make_settings

pytestmark = pytest.mark.anyio

SECRET = "sb_secret_unit-test-not-a-real-key"
DEMO_ID = UUID("11111111-2222-4333-8444-555555555555")
DEMO_EMAIL = "demo-unit@example.com"
DEMO_USER_URL = f"{LOCAL_SUPABASE_URL}/auth/v1/admin/users/{DEMO_ID}"
ADMIN_USERS = f"{LOCAL_SUPABASE_URL}/auth/v1/admin/users"
TOKEN_URL = f"{LOCAL_SUPABASE_URL}/auth/v1/token"

OK = httpx.Response(200, json={"id": str(DEMO_ID)})
NOT_FOUND = httpx.Response(404, json={"code": 404, "error_code": "user_not_found"})
SESSION = httpx.Response(
    200,
    json={
        "access_token": "access-token-value",
        "refresh_token": "refresh-token-value",
        "expires_in": 3600,
        "token_type": "bearer",
        "user": {"id": str(DEMO_ID)},
    },
)
AUTH_DOWN = httpx.Response(500, json={"code": 500, "error_code": "unexpected_failure"})


class FakeLock:
    """Records the order of turn, unlock and lock; can fail on demand."""

    def __init__(self) -> None:
        self.events: list[str] = []
        self.busy = False
        self.unlock_fails = False

    @asynccontextmanager
    async def turn(self) -> AsyncIterator[None]:
        if self.busy:
            raise DemoTurnBusyError
        self.events.append("turn")
        try:
            yield
        finally:
            self.events.append("end turn")

    async def lock(self, user_id: UUID) -> None:
        assert user_id == DEMO_ID
        self.events.append("lock")

    async def unlock(self, user_id: UUID) -> None:
        assert user_id == DEMO_ID
        self.events.append("unlock")
        if self.unlock_fails:
            raise DemoDatabaseUnavailableError("OperationalError")


def demo_app(**overrides: Any) -> tuple[FastAPI, FakeLock]:
    values: dict[str, Any] = {
        "supabase_secret_key": SECRET,
        "demo_user_id": DEMO_ID,
        "demo_email": DEMO_EMAIL,
    }
    app = create_app(make_settings(**(values | overrides)))
    lock = FakeLock()
    app.state.demo_service.lock = lock
    return app, lock


@contextmanager
def auth_api(
    reset: list[Any] | None = None,
    sign_in: list[Any] | None = None,
    create: list[Any] | None = None,
) -> Iterator[list[httpx.Request]]:
    """Mock Supabase Auth; yields every request it receives, in order.

    Kept in our own list because respx clears its call log when the mock ends.
    """
    seen: list[httpx.Request] = []

    def answer(responses: list[Any]) -> Any:
        remaining = iter(responses)

        def respond(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            result = next(remaining)
            if isinstance(result, Exception):
                raise result
            assert isinstance(result, httpx.Response)
            return result

        return respond

    with respx.mock(assert_all_called=False) as mock:
        mock.put(DEMO_USER_URL).side_effect = answer(reset or [OK])
        mock.post(TOKEN_URL).side_effect = answer(sign_in or [SESSION])
        mock.post(ADMIN_USERS).side_effect = answer(create or [OK])
        yield seen


async def click(client: httpx.AsyncClient) -> httpx.Response:
    return await client.post("/api/v1/demo/session")


def body(request: httpx.Request) -> dict[str, Any]:
    result: dict[str, Any] = json.loads(request.content)
    return result


async def test_resets_the_account_and_returns_a_session() -> None:
    app, lock = demo_app()
    with auth_api() as calls:
        async with api_client(app) as client:
            response = await click(client)

    assert response.status_code == 200
    # Only what setSession needs.
    assert response.json() == {
        "access_token": "access-token-value",
        "refresh_token": "refresh-token-value",
    }
    reset = calls[0]
    sign_in = calls[1]
    assert reset.method == "PUT"
    assert reset.headers["apikey"] == SECRET
    password = body(reset)["password"]
    assert body(reset) == {
        "email": DEMO_EMAIL,
        "password": password,
        "email_confirm": True,
        "app_metadata": {"demo": True},
    }
    assert sign_in.url.params["grant_type"] == "password"
    assert body(sign_in) == {"email": DEMO_EMAIL, "password": password}
    # Unlocked only inside the turn, and locked again before the turn ends.
    assert lock.events == ["turn", "unlock", "lock", "end turn"]


async def test_every_click_gets_a_new_random_password() -> None:
    app, _ = demo_app()
    with auth_api(reset=[OK, OK], sign_in=[SESSION, SESSION]) as calls:
        async with api_client(app) as client:
            await click(client)
            await click(client)

    passwords = [body(request)["password"] for request in calls if request.method == "PUT"]
    assert len(passwords) == 2
    assert passwords[0] != passwords[1]
    assert all(len(password) >= 40 for password in passwords)


async def test_creates_the_account_with_the_fixed_id_when_it_is_missing() -> None:
    app, _ = demo_app()
    with auth_api(reset=[NOT_FOUND]) as calls:
        async with api_client(app) as client:
            response = await click(client)

    assert response.status_code == 200
    created = next(request for request in calls if request.url == ADMIN_USERS)
    assert body(created)["id"] == str(DEMO_ID)
    assert body(created)["email"] == DEMO_EMAIL
    assert body(created)["app_metadata"] == {"demo": True}


@pytest.mark.parametrize(
    ("reset", "sign_in"),
    [([AUTH_DOWN], [SESSION]), ([OK], [AUTH_DOWN]), ([OK], [httpx.ConnectError("down")])],
    ids=["reset fails", "sign-in fails", "Auth unreachable"],
)
async def test_a_failure_mid_click_locks_the_account_again(
    reset: list[httpx.Response], sign_in: list[Any]
) -> None:
    app, lock = demo_app()
    with auth_api(reset=reset, sign_in=sign_in):
        async with api_client(app) as client:
            response = await click(client)

    assert response.status_code == 503
    assert response.json()["code"] == "demo_unavailable"
    assert lock.events == ["turn", "unlock", "lock", "end turn"]


async def test_a_database_failure_still_tries_to_lock_again() -> None:
    app, lock = demo_app()
    lock.unlock_fails = True
    with auth_api() as calls:
        async with api_client(app) as client:
            response = await click(client)

    assert response.status_code == 503
    assert response.json()["code"] == "demo_unavailable"
    assert lock.events == ["turn", "unlock", "lock", "end turn"]
    assert not calls


async def test_without_the_secret_key_it_answers_503_and_touches_nothing() -> None:
    app, lock = demo_app(supabase_secret_key=None)
    with auth_api() as calls:
        async with api_client(app) as client:
            response = await click(client)

    assert response.status_code == 503
    assert response.json()["code"] == "demo_unavailable"
    assert not calls
    assert lock.events == []


async def test_a_click_that_waits_too_long_for_its_turn_is_demo_busy() -> None:
    app, lock = demo_app()
    lock.busy = True
    with auth_api() as calls:
        async with api_client(app) as client:
            response = await click(client)

    assert response.status_code == 503
    assert response.json()["code"] == "demo_busy"
    assert not calls


async def test_clicks_are_limited_per_ip() -> None:
    app, _ = demo_app(demo_limit_per_ip=2)
    with auth_api(reset=[OK, OK], sign_in=[SESSION, SESSION]) as calls:
        async with api_client(app) as client:
            allowed = [await click(client) for _ in range(2)]
            refused = await click(client)

    assert [r.status_code for r in allowed] == [200, 200]
    assert refused.status_code == 429
    assert refused.json()["code"] == "rate_limited"
    assert int(refused.headers["Retry-After"]) > 0
    # The refused click never reached Supabase.
    assert len(calls) == 4


async def test_failures_never_log_the_password_or_tokens(caplog: pytest.LogCaptureFixture) -> None:
    app, _ = demo_app()
    caplog.set_level(logging.DEBUG)
    leaky = httpx.Response(400, json={"error_code": "invalid_credentials", "echo": "x"})
    with auth_api(sign_in=[leaky]) as calls:
        async with api_client(app) as client:
            await click(client)

    password = body(calls[0])["password"]
    assert password not in caplog.text
    assert SECRET not in caplog.text
