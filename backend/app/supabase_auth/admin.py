"""Supabase Auth's admin API, called with the secret key (plan Section 13, A52).

Only the backend holds that key; it must never reach the browser (A39). The
key is sent in headers only and is never logged.
"""

import logging
from dataclasses import dataclass
from enum import Enum
from typing import NoReturn
from uuid import UUID

import httpx
from pydantic import SecretStr

logger = logging.getLogger(__name__)

# Error codes Supabase Auth returns when the email is already in use.
ALREADY_EXISTS_CODES = frozenset({"email_exists", "user_already_exists"})
# ... and when it refuses the address itself.
INVALID_EMAIL_CODES = frozenset({"email_address_invalid", "validation_failed"})


class CreateOutcome(Enum):
    CREATED = "created"
    ALREADY_EXISTS = "already_exists"


@dataclass(frozen=True)
class SessionTokens:
    """What the browser needs for `supabase.auth.setSession`. Never logged."""

    access_token: str
    refresh_token: str


class AuthAdminUnavailableError(Exception):
    """Auth could not be reached, timed out, or failed unexpectedly."""


class InvalidEmailError(Exception):
    """Auth refused the email address."""


class AuthAdminClient:
    def __init__(
        self,
        supabase_url: str,
        secret_key: SecretStr | None,
        http: httpx.AsyncClient,
        timeout_seconds: float,
    ) -> None:
        self._users_url = f"{supabase_url}/auth/v1/admin/users"
        self._token_url = f"{supabase_url}/auth/v1/token"
        self._secret_key = secret_key
        self._http = http
        self._timeout = timeout_seconds

    @property
    def configured(self) -> bool:
        """Whether the secret key is set; without it every call would fail."""
        return self._secret_key is not None

    async def create_user_without_password(self, email: str) -> CreateOutcome:
        """Create an email account marked confirmed and with no password (A52).

        "Confirmed" here means created through our API, not that the person
        clicked a link: they prove they own the inbox by signing in through the
        emailed link, then choose a password. Supabase stores no password anyone
        knows, so the account cannot be signed into any other way.
        """
        if self._secret_key is None:
            raise AuthAdminUnavailableError("SUPABASE_SECRET_KEY is not set")
        key = self._secret_key.get_secret_value()
        try:
            response = await self._http.post(
                self._users_url,
                headers={"apikey": key, "Authorization": f"Bearer {key}"},
                json={"email": email, "email_confirm": True},
                timeout=self._timeout,
            )
        except httpx.HTTPError as exc:
            raise AuthAdminUnavailableError(type(exc).__name__) from exc

        if response.is_success:
            return CreateOutcome.CREATED
        code = _error_code(response)
        if code in ALREADY_EXISTS_CODES:
            return CreateOutcome.ALREADY_EXISTS
        if code in INVALID_EMAIL_CODES:
            raise InvalidEmailError(code)
        # Log the status and code only: the body may echo the email address.
        logger.warning(
            "Auth admin create user failed: HTTP %s, code %s", response.status_code, code
        )
        raise AuthAdminUnavailableError(f"HTTP {response.status_code}")

    async def reset_demo_user(self, user_id: UUID, email: str, password: str) -> None:
        """Put the demo account back to `email` and `password`, creating it with
        `user_id` if it is missing (A56).

        Resetting by id, not email, still finds the account if a demo user
        changed its email. `app_metadata.demo` marks it for the lock functions.
        Creating the same id twice fails with a bare 500, which is one reason
        demo clicks take turns.
        """
        fields = {
            "email": email,
            "password": password,
            "email_confirm": True,
            "app_metadata": {"demo": True},
        }
        response = await self._send("PUT", f"{self._users_url}/{user_id}", fields)
        if response.status_code == httpx.codes.NOT_FOUND:
            response = await self._send("POST", self._users_url, {"id": str(user_id), **fields})
        if not response.is_success:
            self._fail("reset demo user", response)

    async def password_session(self, email: str, password: str) -> SessionTokens:
        """Sign in server-side with a password and return the new session.

        The secret key is accepted here as well as on the admin API, so the
        backend needs no second key.
        """
        response = await self._send(
            "POST",
            self._token_url,
            {"email": email, "password": password},
            params={"grant_type": "password"},
        )
        if not response.is_success:
            self._fail("password sign-in", response)
        try:
            body = response.json()
            return SessionTokens(body["access_token"], body["refresh_token"])
        except (ValueError, KeyError, TypeError) as exc:
            raise AuthAdminUnavailableError("unexpected sign-in response") from exc

    async def _send(
        self,
        method: str,
        url: str,
        body: dict[str, object],
        params: dict[str, str] | None = None,
    ) -> httpx.Response:
        if self._secret_key is None:
            raise AuthAdminUnavailableError("SUPABASE_SECRET_KEY is not set")
        key = self._secret_key.get_secret_value()
        try:
            return await self._http.request(
                method,
                url,
                headers={"apikey": key, "Authorization": f"Bearer {key}"},
                json=body,
                params=params,
                timeout=self._timeout,
            )
        except httpx.HTTPError as exc:
            raise AuthAdminUnavailableError(type(exc).__name__) from exc

    def _fail(self, action: str, response: httpx.Response) -> NoReturn:
        # Status and code only: bodies can echo emails or carry tokens.
        code = _error_code(response)
        logger.warning("Auth %s failed: HTTP %s, code %s", action, response.status_code, code)
        raise AuthAdminUnavailableError(f"HTTP {response.status_code}")


def _error_code(response: httpx.Response) -> str | None:
    try:
        body = response.json()
    except ValueError:
        return None
    code = body.get("error_code") if isinstance(body, dict) else None
    return code if isinstance(code, str) else None
