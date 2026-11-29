"""The signing-key cache: refresh, rotation, rate limiting and outages (A32-A34)."""

import asyncio
from collections.abc import AsyncIterator

import httpx
import pytest
import respx

from app.core.jwks import JwksCache, JwksUnavailableError, UnknownSigningKeyError
from tests.tokens import JWKS_URL, SigningKey, jwks

pytestmark = pytest.mark.anyio

CACHE_SECONDS = 600.0
MIN_REFETCH_SECONDS = 30.0


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
async def cache(clock: FakeClock) -> AsyncIterator[JwksCache]:
    async with httpx.AsyncClient() as http_client:
        yield JwksCache(
            JWKS_URL,
            http_client,
            cache_seconds=CACHE_SECONDS,
            min_refetch_seconds=MIN_REFETCH_SECONDS,
            fetch_timeout_seconds=5.0,
            clock=clock,
        )


@respx.mock
async def test_fetches_once_then_serves_from_cache(cache: JwksCache) -> None:
    key = SigningKey("key-1")
    route = respx.get(JWKS_URL).respond(json=jwks(key))

    first = await cache.get_key("key-1")
    second = await cache.get_key("key-1")

    assert first.key_id == second.key_id == "key-1"
    assert route.call_count == 1


@respx.mock
async def test_refreshes_after_cache_time(cache: JwksCache, clock: FakeClock) -> None:
    route = respx.get(JWKS_URL).respond(json=jwks(SigningKey("key-1")))
    await cache.get_key("key-1")

    clock.advance(CACHE_SECONDS)
    await cache.get_key("key-1")

    assert route.call_count == 2


@respx.mock
async def test_unknown_kid_refetches_once_and_finds_rotated_key(
    cache: JwksCache, clock: FakeClock
) -> None:
    old, new = SigningKey("old"), SigningKey("new")
    route = respx.get(JWKS_URL)
    route.side_effect = [
        httpx.Response(200, json=jwks(old)),
        httpx.Response(200, json=jwks(old, new)),
    ]
    await cache.get_key("old")

    clock.advance(MIN_REFETCH_SECONDS)
    key = await cache.get_key("new")

    assert key.key_id == "new"
    assert route.call_count == 2


@respx.mock
async def test_unknown_kid_refetches_at_most_once_per_interval(
    cache: JwksCache, clock: FakeClock
) -> None:
    route = respx.get(JWKS_URL).respond(json=jwks(SigningKey("key-1")))
    await cache.get_key("key-1")
    clock.advance(MIN_REFETCH_SECONDS)

    for made_up_kid in ("forged-1", "forged-2", "forged-3"):
        with pytest.raises(UnknownSigningKeyError):
            await cache.get_key(made_up_kid)

    assert route.call_count == 2  # the first fetch plus one refetch, not one per token


@respx.mock
async def test_unknown_kid_inside_interval_does_not_refetch(cache: JwksCache) -> None:
    route = respx.get(JWKS_URL).respond(json=jwks(SigningKey("key-1")))
    await cache.get_key("key-1")

    with pytest.raises(UnknownSigningKeyError):
        await cache.get_key("forged")

    assert route.call_count == 1


@pytest.mark.parametrize(
    "failure",
    [
        httpx.Response(500),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json=["not", "an", "object"]),
        httpx.Response(200, json={"keys": []}),
        httpx.ConnectError("connection refused"),
        httpx.ReadTimeout("timed out"),
    ],
    ids=["http-500", "not-json", "not-an-object", "no-keys", "connect-error", "timeout"],
)
@respx.mock
async def test_failed_fetch_with_nothing_cached_is_unavailable(
    cache: JwksCache, failure: httpx.Response | Exception
) -> None:
    respx.get(JWKS_URL).mock(side_effect=[failure])

    with pytest.raises(JwksUnavailableError):
        await cache.get_key("key-1")


@respx.mock
async def test_failed_refresh_keeps_using_cached_keys(cache: JwksCache, clock: FakeClock) -> None:
    route = respx.get(JWKS_URL)
    route.side_effect = [
        httpx.Response(200, json=jwks(SigningKey("key-1"))),
        httpx.ConnectError("Auth is down"),
    ]
    await cache.get_key("key-1")

    clock.advance(CACHE_SECONDS)
    key = await cache.get_key("key-1")

    assert key.key_id == "key-1"
    assert route.call_count == 2


@respx.mock
async def test_outage_is_not_retried_inside_interval(cache: JwksCache, clock: FakeClock) -> None:
    route = respx.get(JWKS_URL)
    route.side_effect = [
        httpx.ConnectError("Auth is down"),
        httpx.Response(200, json=jwks(SigningKey("key-1"))),
    ]
    with pytest.raises(JwksUnavailableError):
        await cache.get_key("key-1")
    with pytest.raises(JwksUnavailableError):
        await cache.get_key("key-1")
    assert route.call_count == 1

    clock.advance(MIN_REFETCH_SECONDS)
    assert (await cache.get_key("key-1")).key_id == "key-1"
    assert route.call_count == 2


@respx.mock
async def test_fetch_uses_configured_timeout(cache: JwksCache) -> None:
    route = respx.get(JWKS_URL).respond(json=jwks(SigningKey("key-1")))

    await cache.get_key("key-1")

    assert route.calls.last.request.extensions["timeout"]["read"] == 5.0


@respx.mock
async def test_concurrent_requests_share_one_fetch(cache: JwksCache) -> None:
    route = respx.get(JWKS_URL).respond(json=jwks(SigningKey("key-1")))

    keys = await asyncio.gather(*(cache.get_key("key-1") for _ in range(10)))

    assert {key.key_id for key in keys} == {"key-1"}
    assert route.call_count == 1
