"""Real users and tokens from the local Supabase Auth service, for integration tests.

Users are created through the Auth admin API, already confirmed, never through
public sign-up (plan Section 21, A36), and deleted afterwards.

The local stack's API keys are read from `supabase status` rather than written
here: they are the same well-known defaults on every machine, but a key-shaped
string in the repo would trip secret scanning and set a bad example. CI or a
developer can also set them through TEST_SUPABASE_* environment variables.
"""

import json
import os
import subprocess
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from uuid import UUID, uuid4

import httpx

from tests.conftest import LOCAL_SUPABASE_URL

REPO_ROOT = Path(__file__).resolve().parents[3]
TEST_PASSWORD = "integration-test-password-1"


@dataclass(frozen=True)
class LocalKeys:
    publishable: str  # what the browser uses: public sign-in calls
    secret: str  # backend-only: the admin API
    legacy_anon_jwt: str  # the old-style HS256 anon key, which the API must reject


@cache
def local_keys() -> LocalKeys:
    names = ("TEST_SUPABASE_PUBLISHABLE_KEY", "TEST_SUPABASE_SECRET_KEY", "TEST_SUPABASE_ANON_KEY")
    if all(name in os.environ for name in names):
        return LocalKeys(*(os.environ[name] for name in names))

    # Fails loudly rather than skipping: integration tests must not pass by
    # accident when the stack is down.
    result = subprocess.run(
        ["supabase", "status", "-o", "json"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(
            f"`supabase status` failed; run `supabase start` first.\n{result.stderr.strip()}"
        )
    status = json.loads(result.stdout)
    return LocalKeys(
        publishable=status["PUBLISHABLE_KEY"],
        secret=status["SECRET_KEY"],
        legacy_anon_jwt=status["ANON_KEY"],
    )


@dataclass(frozen=True)
class LocalUser:
    id: UUID
    email: str
    access_token: str


async def create_confirmed_user(http: httpx.AsyncClient) -> LocalUser:
    """Create a confirmed user through the admin API and sign in as them."""
    keys = local_keys()
    email = f"integration-{uuid4()}@example.com"

    created = await http.post(
        f"{LOCAL_SUPABASE_URL}/auth/v1/admin/users",
        headers={"apikey": keys.secret},
        json={"email": email, "password": TEST_PASSWORD, "email_confirm": True},
    )
    created.raise_for_status()
    user_id = UUID(created.json()["id"])

    signed_in = await http.post(
        f"{LOCAL_SUPABASE_URL}/auth/v1/token",
        params={"grant_type": "password"},
        headers={"apikey": keys.publishable},
        json={"email": email, "password": TEST_PASSWORD},
    )
    signed_in.raise_for_status()
    return LocalUser(id=user_id, email=email, access_token=signed_in.json()["access_token"])


async def delete_user(http: httpx.AsyncClient, user_id: UUID) -> None:
    response = await http.delete(
        f"{LOCAL_SUPABASE_URL}/auth/v1/admin/users/{user_id}",
        headers={"apikey": local_keys().secret},
    )
    response.raise_for_status()
