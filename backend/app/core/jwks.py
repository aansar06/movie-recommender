"""Cache of Supabase Auth's public signing keys (its JWKS), fetched asynchronously.

PyJWT's own `PyJWKClient` fetches with a blocking call, which would stall the
event loop, so the keys are fetched here with httpx and PyJWT only parses them
(plan Section 21, A32).

Rules (A33, A34):
- Keys are refreshed after `cache_seconds`.
- A key id we have not seen triggers one refresh, in case the keys were rotated.
- Fetch attempts, successful or not, are spaced by at least `min_refetch_seconds`,
  so made-up key ids or an Auth outage cannot make us hammer the Auth service.
- If a refresh fails, keys from the last successful fetch keep being used.
  Only when there are no such keys is the Auth service reported unavailable.
"""

import asyncio
import logging
import time
from collections.abc import Callable

import httpx
from jwt import PyJWK, PyJWKSet
from jwt.exceptions import PyJWKSetError

logger = logging.getLogger(__name__)


class JwksUnavailableError(Exception):
    """No signing keys could be fetched and none are cached."""


class UnknownSigningKeyError(Exception):
    """The token names a key id the Auth service does not publish."""


class JwksCache:
    def __init__(
        self,
        url: str,
        http_client: httpx.AsyncClient,
        *,
        cache_seconds: float,
        min_refetch_seconds: float,
        fetch_timeout_seconds: float,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._url = url
        self._http = http_client
        self._cache_seconds = cache_seconds
        self._min_refetch_seconds = min_refetch_seconds
        self._fetch_timeout_seconds = fetch_timeout_seconds
        self._clock = clock

        self._keys: dict[str, PyJWK] = {}
        self._fetched_at: float | None = None  # last successful fetch
        self._attempted_at: float | None = None  # last fetch attempt, successful or not
        # One fetch at a time: concurrent requests wait for it instead of each fetching.
        self._lock = asyncio.Lock()

    async def get_key(self, kid: str) -> PyJWK:
        """Return the public key with this key id, refreshing the cache if needed.

        Raises UnknownSigningKeyError if the key is still unknown after a refresh,
        and JwksUnavailableError if there are no keys at all.
        """
        if self._is_stale():
            await self._refresh()
        if kid not in self._keys:
            await self._refresh()  # the keys may have been rotated

        if not self._keys:
            raise JwksUnavailableError
        try:
            return self._keys[kid]
        except KeyError:
            raise UnknownSigningKeyError from None

    def _is_stale(self) -> bool:
        return self._fetched_at is None or self._clock() - self._fetched_at >= self._cache_seconds

    def _may_attempt(self) -> bool:
        return (
            self._attempted_at is None
            or self._clock() - self._attempted_at >= self._min_refetch_seconds
        )

    async def _refresh(self) -> None:
        async with self._lock:
            # Another request may have refreshed while this one waited for the lock.
            if not self._may_attempt():
                return
            self._attempted_at = self._clock()
            try:
                keys = await self._fetch()
            except (httpx.HTTPError, ValueError, PyJWKSetError) as exc:
                # Keep any keys from the last successful fetch (A34). The URL and
                # error type are enough to debug; nothing here contains a token.
                logger.warning("Could not fetch signing keys from %s: %r", self._url, exc)
                return
            self._keys = keys
            self._fetched_at = self._clock()

    async def _fetch(self) -> dict[str, PyJWK]:
        response = await self._http.get(self._url, timeout=self._fetch_timeout_seconds)
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError("JWKS response is not a JSON object")
        # PyJWKSet skips keys it cannot use and raises if none are left.
        key_set = PyJWKSet.from_dict(data)
        return {key.key_id: key for key in key_set.keys if key.key_id}
