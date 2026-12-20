"""Email sign-up through the API (plan Section 21, A52).

The account is created here with no password; the browser then asks Supabase
for a sign-in link, and the person chooses a password after opening it. Every
outcome that reaches the end looks the same to the caller, in content and in
timing, so the endpoint never reveals whether an email has an account (A49).
"""

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from app.core.rate_limit import RateLimiter
from app.supabase_auth.admin import AuthAdminClient


class SignupRateLimitedError(Exception):
    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__(f"retry after {retry_after_seconds}s")
        self.retry_after_seconds = retry_after_seconds


@dataclass
class SignupService:
    admin: AuthAdminClient
    ip_limiter: RateLimiter
    email_limiter: RateLimiter
    min_response_seconds: float
    clock: Callable[[], float] = time.monotonic
    sleep: Callable[[float], Awaitable[None]] = field(default=asyncio.sleep)

    async def request_signup(self, email: str, client_ip: str) -> None:
        """Make sure an account exists for `email`.

        Raises SignupRateLimitedError, or the admin client's InvalidEmailError
        and AuthAdminUnavailableError.
        """
        started = self.clock()
        email = normalise_email(email)

        # Check both limits before counting against either, so a request
        # refused by one limit does not use up the other.
        waits = [
            wait
            for wait in (
                self.ip_limiter.retry_after(client_ip),
                self.email_limiter.retry_after(email),
            )
            if wait is not None
        ]
        if waits:
            raise SignupRateLimitedError(max(waits))
        self.ip_limiter.record(client_ip)
        self.email_limiter.record(email)

        # Created or already there: the caller is told the same either way.
        await self.admin.create_user_without_password(email)

        # Creating takes longer than finding an existing account; waiting out a
        # minimum time keeps the two from being told apart by timing (A52).
        remaining = self.min_response_seconds - (self.clock() - started)
        if remaining > 0:
            await self.sleep(remaining)


def normalise_email(email: str) -> str:
    """Supabase stores emails in lower case; limit on the same form, so
    "A@x.com" and "a@x.com" share one per-email limit."""
    return email.strip().lower()
