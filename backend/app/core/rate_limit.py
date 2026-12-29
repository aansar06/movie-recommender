"""A simple in-memory sliding-window rate limiter (plan Section 11, A17, A52).

Counts are kept per instance and lost on restart; A52 accepts that. Keys are
whatever the caller limits on, such as a client IP or an email address.
"""

import math
import time
from collections import deque
from collections.abc import Callable


class RateLimiter:
    """Allows at most `limit` hits per key within any `window_seconds`."""

    def __init__(
        self,
        limit: int,
        window_seconds: float,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if limit < 1 or window_seconds <= 0:
            raise ValueError("limit must be at least 1 and the window positive")
        self._limit = limit
        self._window = window_seconds
        self._clock = clock
        self._hits: dict[str, deque[float]] = {}
        self._last_sweep = clock()

    def retry_after(self, key: str) -> int | None:
        """Whole seconds until `key` may try again, or None if it may now.

        Checking does not count as a hit, so a caller can check several limits
        and record against all of them only when every one allows the request.
        It also stores nothing for a key it has not seen: refused requests never
        reach `record` and its sweep, so a check that stored keys would let a
        client grow memory with a new key on every refused request.
        """
        hits = self._hits.get(key)
        if hits is None:
            return None
        self._drop_expired(hits)
        if len(hits) < self._limit:
            return None
        # The oldest hit in the window is the next to expire.
        return max(1, math.ceil(hits[0] + self._window - self._clock()))

    def record(self, key: str) -> None:
        hits = self._hits.setdefault(key, deque())
        self._drop_expired(hits)
        hits.append(self._clock())
        self._sweep()

    def _drop_expired(self, hits: deque[float]) -> None:
        cutoff = self._clock() - self._window
        while hits and hits[0] <= cutoff:
            hits.popleft()

    def _sweep(self) -> None:
        """Forget keys with no recent hits, at most once per window, so memory
        holds only keys seen in about the last two windows."""
        now = self._clock()
        if now - self._last_sweep < self._window:
            return
        self._last_sweep = now
        cutoff = now - self._window
        for key in [key for key, hits in self._hits.items() if not hits or hits[-1] <= cutoff]:
            del self._hits[key]
