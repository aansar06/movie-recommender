"""Verifies Supabase access tokens and yields the signed-in user (plan Section 11).

The browser sends `Authorization: Bearer <access token>`. The token is trusted
only after every check in plan Section 21, A33, passes. Failures use the codes
in A34. Tokens are never logged: they are live credentials.
"""

import logging
from dataclasses import dataclass
from typing import Annotated, Any
from uuid import UUID

import jwt
from fastapi import Depends, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.errors import AppError
from app.core.jwks import JwksCache, JwksUnavailableError, UnknownSigningKeyError
from app.core.openapi import error
from app.core.settings import Settings

logger = logging.getLogger(__name__)

# Claims every access token must carry (A33).
REQUIRED_CLAIMS = ["exp", "iat", "sub", "aud", "iss"]
# Supabase also issues tokens for the "anon" and "service_role" roles; only a
# signed-in user's token is accepted (A33).
REQUIRED_ROLE = "authenticated"

# RFC 6750: a 401 for a bearer-protected resource names the scheme to use.
WWW_AUTHENTICATE = {"WWW-Authenticate": "Bearer"}


@dataclass(frozen=True)
class CurrentUser:
    id: UUID


class InvalidTokenError(Exception):
    """The token failed a check. Deliberately not told to the caller (A34)."""


async def verify_token(token: str, settings: Settings, jwks: JwksCache) -> CurrentUser:
    """Return the token's user if every A33 check passes, else raise InvalidTokenError.

    Raises JwksUnavailableError when no signing keys are available at all.
    """
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise InvalidTokenError("malformed header") from exc

    # Reject disallowed algorithms ("none", HS256, ...) before looking up keys,
    # so such tokens cannot trigger a key refetch. The allow-list, not the
    # header, decides which algorithm verifies the signature.
    if header.get("alg") not in settings.jwt_allowed_algorithms:
        raise InvalidTokenError("algorithm not allowed")
    kid = header.get("kid")
    if not isinstance(kid, str) or not kid:
        raise InvalidTokenError("no key id")

    try:
        key = await jwks.get_key(kid)
    except UnknownSigningKeyError as exc:
        raise InvalidTokenError("unknown key id") from exc

    try:
        claims = jwt.decode(
            token,
            key=key,
            algorithms=settings.jwt_allowed_algorithms,
            audience=settings.jwt_audience,
            issuer=settings.jwt_issuer,
            leeway=settings.jwt_leeway_seconds,
            options={"require": REQUIRED_CLAIMS},
        )
    except jwt.PyJWTError as exc:
        raise InvalidTokenError(type(exc).__name__) from exc

    if claims.get("role") != REQUIRED_ROLE:
        raise InvalidTokenError("wrong role")
    try:
        user_id = UUID(str(claims["sub"]))
    except ValueError as exc:
        raise InvalidTokenError("sub is not a user id") from exc
    return CurrentUser(id=user_id)


# auto_error=False: a missing header or a non-Bearer scheme returns None, so the
# dependency can answer in our error shape. It also documents the scheme in OpenAPI.
bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> CurrentUser:
    """FastAPI dependency: the signed-in user, from a verified access token only."""
    if credentials is None:
        raise AppError(
            status.HTTP_401_UNAUTHORIZED,
            "not_authenticated",
            "Sign in to continue.",
            headers=WWW_AUTHENTICATE,
        )

    settings: Settings = request.app.state.settings
    jwks: JwksCache = request.app.state.jwks
    try:
        return await verify_token(credentials.credentials, settings, jwks)
    except InvalidTokenError as exc:
        # Log which check failed (never the token) to help debugging; the caller
        # only learns that the token was rejected.
        logger.info("Rejected access token: %s", exc)
        raise AppError(
            status.HTTP_401_UNAUTHORIZED,
            "invalid_token",
            "Your session is invalid or has expired. Sign in again.",
            headers=WWW_AUTHENTICATE,
        ) from None
    except JwksUnavailableError:
        raise AppError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "auth_unavailable",
            "Sign-in is temporarily unavailable. Try again shortly.",
        ) from None


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]

# For the `responses=` of every router whose routes use CurrentUserDep, so the
# OpenAPI schema (and the frontend's generated types) list these errors (A34).
AUTH_ERRORS: dict[int | str, dict[str, Any]] = {
    401: error(
        "No bearer token (`not_authenticated`) or a token that failed verification"
        " (`invalid_token`). Includes `WWW-Authenticate: Bearer`."
    ),
    503: error("The signing keys cannot be fetched and none are cached (`auth_unavailable`)."),
}
