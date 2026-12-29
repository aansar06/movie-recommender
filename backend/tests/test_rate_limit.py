"""The in-memory sliding-window rate limiter (plan Section 11, A17, A52)."""

import pytest

from app.core.rate_limit import RateLimiter


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def limiter(limit: int = 2, window: float = 60.0) -> tuple[RateLimiter, FakeClock]:
    clock = FakeClock()
    return RateLimiter(limit, window, clock=clock), clock


def test_allows_up_to_the_limit_then_refuses() -> None:
    rl, _ = limiter(limit=2)

    assert rl.retry_after("a") is None
    rl.record("a")
    assert rl.retry_after("a") is None
    rl.record("a")
    assert rl.retry_after("a") is not None


def test_checking_does_not_count_as_a_hit() -> None:
    rl, _ = limiter(limit=1)

    for _ in range(5):
        assert rl.retry_after("a") is None


def test_keys_are_limited_separately() -> None:
    rl, _ = limiter(limit=1)
    rl.record("a")

    assert rl.retry_after("a") is not None
    assert rl.retry_after("b") is None


def test_retry_after_counts_down_to_the_oldest_hit_expiring() -> None:
    rl, clock = limiter(limit=2, window=60)
    rl.record("a")
    clock.now += 20
    rl.record("a")

    assert rl.retry_after("a") == 40
    clock.now += 39.5
    assert rl.retry_after("a") == 1  # never 0 while still blocked
    clock.now += 0.5
    assert rl.retry_after("a") is None  # the first hit has left the window


def test_forgets_idle_keys_after_a_window() -> None:
    rl, clock = limiter(limit=5, window=60)
    rl.record("idle")
    clock.now += 61
    rl.record("active")

    assert set(rl._hits) == {"active"}


def test_checking_unseen_keys_stores_nothing() -> None:
    # Regression (PR #11 review): refused requests only check, never record, so
    # checks that stored keys let a client grow memory without limit.
    rl, _ = limiter(limit=1)
    rl.record("seen")

    for n in range(1000):
        assert rl.retry_after(f"unseen-{n}") is None

    assert set(rl._hits) == {"seen"}


@pytest.mark.parametrize(("limit", "window"), [(0, 60.0), (1, 0.0)])
def test_rejects_meaningless_limits(limit: int, window: float) -> None:
    with pytest.raises(ValueError):
        RateLimiter(limit, window)
