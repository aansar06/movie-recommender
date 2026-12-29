"""POST /api/v1/auth/signup (plan Section 21, A52), with Supabase Auth mocked."""

import json
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
import respx

from app.main import create_app
from app.services.signup import normalise_email
from tests.conftest import LOCAL_SUPABASE_URL, api_client, make_settings

pytestmark = pytest.mark.anyio

ADMIN_USERS = f"{LOCAL_SUPABASE_URL}/auth/v1/admin/users"
SECRET = "sb_secret_unit-test-not-a-real-key"


def signup_app(**overrides: Any) -> Any:
    values: dict[str, Any] = {
        "supabase_secret_key": SECRET,
        # Most tests do not need the timing floor; one test checks it directly.
        "signup_min_response_seconds": 0.0,
    }
    return create_app(make_settings(**(values | overrides)))


@contextmanager
def admin_api(*responses: httpx.Response) -> Iterator[respx.Route]:
    with respx.mock(assert_all_called=False) as mock:
        route = mock.post(ADMIN_USERS)
        route.side_effect = list(responses)
        yield route


CREATED = httpx.Response(200, json={"id": "new-user", "email": "x@example.com"})
EXISTS = httpx.Response(422, json={"code": 422, "error_code": "email_exists", "msg": "taken"})


async def post(client: httpx.AsyncClient, email: str) -> httpx.Response:
    return await client.post("/api/v1/auth/signup", json={"email": email})


async def test_creates_a_confirmed_account_with_no_password() -> None:
    with admin_api(CREATED) as route:
        async with api_client(signup_app()) as client:
            response = await post(client, "  New@Example.com ")

    assert response.status_code == 204
    request = route.calls.last.request
    # Only these two fields: no password is ever set here (A52).
    assert json.loads(request.content) == {"email": "new@example.com", "email_confirm": True}
    assert request.headers["apikey"] == SECRET
    assert request.headers["Authorization"] == f"Bearer {SECRET}"


async def test_an_existing_email_gets_the_same_answer() -> None:
    with admin_api(CREATED, EXISTS):
        async with api_client(signup_app()) as client:
            new = await post(client, "a@example.com")
            existing = await post(client, "b@example.com")

    assert (new.status_code, new.content) == (existing.status_code, existing.content)
    assert new.headers.get("content-type") == existing.headers.get("content-type")


async def test_a_malformed_email_never_reaches_supabase() -> None:
    with admin_api() as route:
        async with api_client(signup_app()) as client:
            response = await post(client, "not-an-email")

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert not route.called


async def test_an_email_supabase_refuses_is_invalid_email() -> None:
    refused = httpx.Response(400, json={"error_code": "email_address_invalid", "msg": "no"})
    with admin_api(refused):
        async with api_client(signup_app()) as client:
            response = await post(client, "a@invalid.example")

    assert response.status_code == 422
    assert response.json() == {"code": "invalid_email", "message": "Enter a valid email address."}


async def test_limits_each_ip() -> None:
    with admin_api(*[CREATED] * 3) as route:
        async with api_client(signup_app(signup_limit_per_ip=2)) as client:
            first = await post(client, "a@example.com")
            second = await post(client, "b@example.com")
            third = await post(client, "c@example.com")

    assert [first.status_code, second.status_code] == [204, 204]
    assert third.status_code == 429
    assert third.json()["code"] == "rate_limited"
    assert int(third.headers["Retry-After"]) > 0
    assert route.call_count == 2


async def test_limits_each_email_whatever_its_case() -> None:
    with admin_api(*[EXISTS] * 3) as route:
        async with api_client(signup_app(signup_limit_per_email=2)) as client:
            await post(client, "same@example.com")
            await post(client, "SAME@example.com")
            third = await post(client, " Same@Example.com")
            other = await post(client, "other@example.com")

    assert third.status_code == 429
    assert other.status_code == 204
    assert route.call_count == 3


@pytest.mark.parametrize(
    "variant",
    ["same@example.com", " same@example.com", "same@example.com \t", "\tSAME@Example.COM  "],
)
def test_emails_are_trimmed_and_lower_cased_before_limiting(variant: str) -> None:
    assert normalise_email(variant) == "same@example.com"


async def test_spacing_and_case_variants_share_one_email_limit() -> None:
    with admin_api(*[EXISTS] * 2) as route:
        async with api_client(signup_app(signup_limit_per_email=1)) as client:
            first = await post(client, "same@example.com")
            padded = await post(client, "  SAME@example.com\t")

    assert first.status_code == 204
    assert padded.status_code == 429
    assert route.call_count == 1


async def test_a_refused_request_does_not_use_up_the_other_limit() -> None:
    # The per-email limit refuses the second request; it must not also count
    # against the IP, or the third (a new email) would be refused too.
    with admin_api(*[CREATED] * 3):
        async with api_client(
            signup_app(signup_limit_per_email=1, signup_limit_per_ip=2)
        ) as client:
            await post(client, "same@example.com")
            refused = await post(client, "same@example.com")
            new_email = await post(client, "new@example.com")

    assert refused.status_code == 429
    assert new_email.status_code == 204


async def test_requests_refused_by_the_ip_limit_store_no_email_keys() -> None:
    # Regression (PR #11 review): once an IP is limited, each new email it sends
    # used to leave a key in the email limiter, growing memory without bound.
    app = signup_app(signup_limit_per_ip=1)
    with admin_api(CREATED):
        async with api_client(app) as client:
            await post(client, "first@example.com")
            refused = [await post(client, f"made-up-{n}@example.com") for n in range(50)]
            email_keys = set(app.state.signup_service.email_limiter._hits)

    assert {r.status_code for r in refused} == {429}
    assert email_keys == {"first@example.com"}


@pytest.mark.parametrize(
    "failure",
    [
        httpx.ConnectError("refused"),
        httpx.ReadTimeout("slow"),
        httpx.Response(500, json={"msg": "boom"}),
    ],
    ids=["unreachable", "timeout", "server-error"],
)
async def test_auth_failures_are_auth_unavailable(failure: Any) -> None:
    with respx.mock() as mock:
        mock.post(ADMIN_USERS).side_effect = [failure]
        async with api_client(signup_app()) as client:
            response = await post(client, "a@example.com")

    assert response.status_code == 503
    assert response.json()["code"] == "auth_unavailable"


async def test_without_the_secret_key_it_is_unavailable_and_calls_nothing() -> None:
    with admin_api() as route:
        async with api_client(signup_app(supabase_secret_key=None)) as client:
            response = await post(client, "a@example.com")

    assert response.status_code == 503
    assert not route.called


async def test_every_answer_waits_out_the_minimum_response_time() -> None:
    app = signup_app(signup_min_response_seconds=0.5)
    service = app.state.signup_service
    slept: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        slept.append(seconds)

    service.sleep = fake_sleep
    service.clock = iter([10.0, 10.08, 20.0, 20.005]).__next__  # start, end per call

    with admin_api(CREATED, EXISTS):
        async with api_client(app) as client:
            await post(client, "a@example.com")  # created in 80 ms
            await post(client, "b@example.com")  # found in 5 ms

    # Both answers end 0.5 s after they started.
    assert slept == pytest.approx([0.42, 0.495])


def test_the_secret_key_is_hidden_in_reprs() -> None:
    settings = make_settings(supabase_secret_key=SECRET)

    assert SECRET not in repr(settings)
