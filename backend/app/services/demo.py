"""The demo account's "Try the demo" session (plan Section 13; Section 21, A56).

Each click resets the account's email and gives it a new random password,
signs in with that password server-side, and hands the session to the browser.
The password is used once and forgotten, so no demo password is stored
anywhere, and nobody can use it to change the account's password later.

Between clicks the account is locked against email changes (A56). Clicks take
turns, so one click cannot change the password or lock while another is midway.
"""

import secrets
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

from app.core.rate_limit import RateLimiter
from app.supabase_auth.admin import AuthAdminClient, AuthAdminUnavailableError, SessionTokens


class DemoRateLimitedError(Exception):
    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__(f"retry after {retry_after_seconds}s")
        self.retry_after_seconds = retry_after_seconds


class DemoLock(Protocol):
    """Clicks take turns, and the email-change lock is set and cleared."""

    def turn(self) -> AbstractAsyncContextManager[None]: ...

    async def lock(self, user_id: UUID) -> None: ...

    async def unlock(self, user_id: UUID) -> None: ...


def random_password() -> str:
    # 32 random bytes: far beyond guessing, and used for one sign-in only.
    return secrets.token_urlsafe(32)


@dataclass
class DemoService:
    admin: AuthAdminClient
    lock: DemoLock
    ip_limiter: RateLimiter
    user_id: UUID
    email: str
    new_password: Callable[[], str] = random_password

    async def start_session(self, client_ip: str) -> SessionTokens:
        """Reset the demo account and return a fresh session for it.

        Raises DemoRateLimitedError, AuthAdminUnavailableError, or the lock's
        busy and unavailable errors.
        """
        wait = self.ip_limiter.retry_after(client_ip)
        if wait is not None:
            raise DemoRateLimitedError(wait)
        self.ip_limiter.record(client_ip)

        # Fail before touching the database if the click cannot succeed.
        if not self.admin.configured:
            raise AuthAdminUnavailableError("SUPABASE_SECRET_KEY is not set")

        async with self.lock.turn():
            try:
                # Auth refuses password sign-in while the account is locked.
                await self.lock.unlock(self.user_id)
                password = self.new_password()
                await self.admin.reset_demo_user(self.user_id, self.email, password)
                return await self.admin.password_session(self.email, password)
            finally:
                # Whatever happened above, never leave the account unlocked (A56).
                await self.lock.lock(self.user_id)
