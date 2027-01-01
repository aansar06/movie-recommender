"""POST /api/v1/demo/session against the running local Supabase (plan Section 21, A56).

Each test uses its own demo account id and email, so tests never touch a
developer's real demo account or each other, and deletes it afterwards.

No email is sent: the admin API sends none, and the email change a demo session
tries is refused before Auth sends anything, so CI still needs no test inbox.
"""

import asyncio
from collections.abc import AsyncIterator
from typing import Any
from uuid import UUID, uuid4

import httpx
import jwt
import pytest
from fastapi import FastAPI
from sqlalchemy import text

from app.db.session import create_engine
from app.main import create_app
from app.repositories.demo_lock import DEMO_TURN_LOCK_KEY
from app.supabase_auth.admin import AuthAdminUnavailableError
from tests.conftest import LOCAL_SUPABASE_URL, api_client, make_settings
from tests.integration.local_auth import create_confirmed_user, delete_user, local_keys

pytestmark = [pytest.mark.anyio, pytest.mark.integration]

AUTH = f"{LOCAL_SUPABASE_URL}/auth/v1"


@pytest.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient(timeout=10) as client:
        yield client


@pytest.fixture
async def demo_id(http: httpx.AsyncClient) -> AsyncIterator[UUID]:
    user_id = uuid4()
    yield user_id
    response = await http.delete(
        f"{AUTH}/admin/users/{user_id}", headers={"apikey": local_keys().secret}
    )
    assert response.status_code in (200, 404), response.text


def demo_app(demo_id: UUID, **overrides: Any) -> FastAPI:
    values: dict[str, Any] = {
        "supabase_secret_key": local_keys().secret,
        "demo_user_id": demo_id,
        "demo_email": demo_email(demo_id),
    }
    return create_app(make_settings(**(values | overrides)))


def demo_email(demo_id: UUID) -> str:
    return f"demo-{demo_id}@example.com"


async def account(demo_id: UUID) -> dict[str, Any]:
    """The account's row as Auth stores it, read straight from the database."""
    engine = create_engine(make_settings())
    try:
        async with engine.connect() as connection:
            row = (
                await connection.execute(
                    text(
                        "select email, is_sso_user, email_confirmed_at, raw_app_meta_data "
                        "from auth.users where id = :id"
                    ),
                    {"id": demo_id},
                )
            ).one()
    finally:
        await engine.dispose()
    return dict(row._mapping)


async def me(client: httpx.AsyncClient, access_token: str) -> httpx.Response:
    return await client.get("/api/v1/me", headers={"Authorization": f"Bearer {access_token}"})


async def test_the_first_click_creates_the_account_and_returns_a_working_session(
    demo_id: UUID,
) -> None:
    async with api_client(demo_app(demo_id)) as client:
        response = await client.post("/api/v1/demo/session")
        assert response.status_code == 200, response.text
        signed_in = await me(client, response.json()["access_token"])

    assert signed_in.status_code == 200
    assert signed_in.json() == {"user_id": str(demo_id), "is_demo": True}
    row = await account(demo_id)
    assert row["email"] == demo_email(demo_id)
    assert row["email_confirmed_at"] is not None
    assert row["raw_app_meta_data"]["demo"] is True
    # Locked against email changes once the click is over.
    assert row["is_sso_user"] is True


async def test_a_demo_session_cannot_change_the_email(
    demo_id: UUID, http: httpx.AsyncClient
) -> None:
    # The guard A56 asks for: if the lock stopped working, Auth would accept
    # this and email the new address.
    async with api_client(demo_app(demo_id)) as client:
        session = (await client.post("/api/v1/demo/session")).json()

    response = await http.put(
        f"{AUTH}/user",
        headers={
            "apikey": local_keys().publishable,
            "Authorization": f"Bearer {session['access_token']}",
        },
        json={"email": f"stranger-{uuid4()}@example.com"},
    )

    assert response.status_code == 422, response.text
    assert response.json()["error_code"] == "user_sso_managed"
    assert (await account(demo_id))["email"] == demo_email(demo_id)


async def test_a_demo_session_cannot_set_a_password(demo_id: UUID, http: httpx.AsyncClient) -> None:
    async with api_client(demo_app(demo_id)) as client:
        session = (await client.post("/api/v1/demo/session")).json()
    claims = jwt.decode(session["access_token"], options={"verify_signature": False})
    headers = {
        "apikey": local_keys().publishable,
        "Authorization": f"Bearer {session['access_token']}",
    }

    # /set-password shows its form only for a fresh emailed-link sign-in (A53);
    # the demo session signed in with a password.
    assert [entry["method"] for entry in claims["amr"]] == ["password"]

    # Supabase refuses too: the lock blocks password changes (A56) ...
    locked = await http.put(f"{AUTH}/user", headers=headers, json={"password": "new-password-1"})
    assert locked.status_code == 422, locked.text
    assert locked.json()["error_code"] == "user_sso_managed"

    # ... and even unlocked, it asks for the current password (A53), which
    # was random and thrown away.
    engine = create_engine(make_settings())
    try:
        async with engine.begin() as connection:
            await connection.execute(
                text("select private.unlock_demo_account(:id)"), {"id": demo_id}
            )
    finally:
        await engine.dispose()
    unlocked = await http.put(f"{AUTH}/user", headers=headers, json={"password": "new-password-1"})
    assert unlocked.status_code == 400, unlocked.text
    assert unlocked.json()["error_code"] == "current_password_required"


async def test_the_next_click_puts_back_a_changed_email_and_password(
    demo_id: UUID, http: httpx.AsyncClient
) -> None:
    app = demo_app(demo_id)
    async with api_client(app) as client:
        assert (await client.post("/api/v1/demo/session")).status_code == 200
        # Changed from outside, as if someone got past the lock.
        changed = await http.put(
            f"{AUTH}/admin/users/{demo_id}",
            headers={"apikey": local_keys().secret},
            json={"email": f"changed-{uuid4()}@example.com", "password": "someone-elses-1"},
        )
        changed.raise_for_status()

        response = await client.post("/api/v1/demo/session")
        assert response.status_code == 200, response.text
        assert (await me(client, response.json()["access_token"])).status_code == 200

    assert (await account(demo_id))["email"] == demo_email(demo_id)


async def test_two_clicks_at_once_both_succeed(demo_id: UUID) -> None:
    async with api_client(demo_app(demo_id)) as client:
        first, second = await asyncio.gather(
            client.post("/api/v1/demo/session"), client.post("/api/v1/demo/session")
        )
        assert (first.status_code, second.status_code) == (200, 200), (first.text, second.text)
        # A later click's new password does not end an earlier click's session.
        for response in (first, second):
            assert (await me(client, response.json()["access_token"])).status_code == 200

    assert (await account(demo_id))["is_sso_user"] is True


async def test_a_failure_mid_click_leaves_the_account_locked(demo_id: UUID) -> None:
    app = demo_app(demo_id)

    async def sign_in_fails(email: str, password: str) -> Any:
        raise AuthAdminUnavailableError("simulated")

    async with api_client(app) as client:
        # The account exists and is unlocked mid-click when sign-in fails.
        app.state.demo_service.admin.password_session = sign_in_fails
        response = await client.post("/api/v1/demo/session")

    assert response.status_code == 503
    assert (await account(demo_id))["is_sso_user"] is True


async def test_a_click_that_cannot_get_its_turn_answers_demo_busy(demo_id: UUID) -> None:
    engine = create_engine(make_settings())
    try:
        async with engine.connect() as holder, holder.begin():
            # Another click is midway: it holds the turn.
            await holder.execute(
                text("select pg_advisory_xact_lock(:key)"), {"key": DEMO_TURN_LOCK_KEY}
            )
            async with api_client(demo_app(demo_id, demo_lock_wait_seconds=0.2)) as client:
                response = await client.post("/api/v1/demo/session")
    finally:
        await engine.dispose()

    assert response.status_code == 503
    assert response.json()["code"] == "demo_busy"


async def test_the_lock_functions_never_touch_other_accounts(http: httpx.AsyncClient) -> None:
    user = await create_confirmed_user(http)
    engine = create_engine(make_settings())
    try:
        async with engine.begin() as connection:
            await connection.execute(text("select private.lock_demo_account(:id)"), {"id": user.id})
        assert (await account(user.id))["is_sso_user"] is False
    finally:
        await engine.dispose()
        await delete_user(http, user.id)


@pytest.mark.parametrize("role", ["anon", "authenticated"])
async def test_browser_roles_cannot_call_the_lock_functions(role: str) -> None:
    engine = create_engine(make_settings())
    try:
        async with engine.connect() as connection, connection.begin():
            await connection.execute(text(f"set local role {role}"))
            with pytest.raises(Exception, match="permission denied"):
                await connection.execute(
                    text("select private.unlock_demo_account(:id)"), {"id": uuid4()}
                )
    finally:
        await engine.dispose()
