"""Signing keys and access tokens shaped like Supabase Auth's, for unit tests.

Real Supabase tokens are signed with an ES256 key whose public half is
published as a JWKS; these helpers make both so tests need no Auth service.
"""

import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

import jwt
import respx
from cryptography.hazmat.primitives.asymmetric import ec
from jwt.algorithms import ECAlgorithm

from tests.conftest import LOCAL_SUPABASE_URL

ISSUER = f"{LOCAL_SUPABASE_URL}/auth/v1"
JWKS_URL = f"{ISSUER}/.well-known/jwks.json"
USER_ID = UUID("6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b")


@dataclass
class SigningKey:
    kid: str
    private_key: ec.EllipticCurvePrivateKey = field(
        default_factory=lambda: ec.generate_private_key(ec.SECP256R1())
    )

    def public_jwk(self) -> dict[str, Any]:
        jwk: dict[str, Any] = ECAlgorithm.to_jwk(self.private_key.public_key(), as_dict=True)
        return jwk | {"kid": self.kid, "alg": "ES256", "use": "sig"}


def jwks(*keys: SigningKey) -> dict[str, Any]:
    return {"keys": [key.public_jwk() for key in keys]}


def claims(**overrides: Any) -> dict[str, Any]:
    """Valid access-token claims; pass a claim as None to leave it out."""
    now = int(time.time())
    values: dict[str, Any] = {
        "iss": ISSUER,
        "aud": "authenticated",
        "sub": str(USER_ID),
        "role": "authenticated",
        "iat": now,
        "exp": now + 3600,
        "email": "user@example.com",
    }
    values.update(overrides)
    return {name: value for name, value in values.items() if value is not None}


def make_token(key: SigningKey, kid: str | None = None, **claim_overrides: Any) -> str:
    """An ES256 token signed by `key`, naming `kid` (default: the key's own id)."""
    return jwt.encode(
        claims(**claim_overrides),
        key.private_key,
        algorithm="ES256",
        headers={"kid": kid or key.kid},
    )


@contextmanager
def mocked_jwks(*keys: SigningKey) -> Iterator[respx.Route]:
    """Serve these keys at the local JWKS URL; yields the route to count fetches."""
    # assert_all_called=False: requests rejected before the key lookup never fetch.
    with respx.mock(assert_all_called=False) as mock:
        yield mock.get(JWKS_URL).respond(json=jwks(*keys))
