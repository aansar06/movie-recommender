"""Supabase Auth's admin API, called with the secret key (plan Section 13, A52).

Only the backend holds that key; it must never reach the browser (A39). The
key is sent in headers only and is never logged.
"""

import logging
from enum import Enum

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
        self._secret_key = secret_key
        self._http = http
        self._timeout = timeout_seconds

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


def _error_code(response: httpx.Response) -> str | None:
    try:
        body = response.json()
    except ValueError:
        return None
    code = body.get("error_code") if isinstance(body, dict) else None
    return code if isinstance(code, str) else None
