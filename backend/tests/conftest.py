import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.core.settings import Settings
from app.main import create_app

# Tests read TEST_DATABASE_URL, never DATABASE_URL, so they can never touch the
# database a developer's `.env` points at. The default is the local Supabase stack.
LOCAL_SUPABASE_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", LOCAL_SUPABASE_DATABASE_URL)

# The local Supabase stack's API gateway. Unit tests mock it with respx; only
# integration tests reach it.
LOCAL_SUPABASE_URL = "http://127.0.0.1:54321"

# Nothing listens on port 1, so connecting fails immediately and deterministically.
UNREACHABLE_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:1/postgres"


@pytest.fixture
def anyio_backend() -> str:
    """Run `@pytest.mark.anyio` tests on asyncio, the loop the app runs on."""
    return "asyncio"


def make_settings(database_url: str = TEST_DATABASE_URL, **overrides: Any) -> Settings:
    # _env_file=None so a developer's local `.env` cannot change test results.
    values: dict[str, Any] = {
        "environment": "test",
        "database_url": database_url,
        "supabase_url": LOCAL_SUPABASE_URL,
    }
    return Settings(_env_file=None, **(values | overrides))


@asynccontextmanager
async def api_client(
    app: FastAPI | None = None, *, raise_app_exceptions: bool = True
) -> AsyncIterator[AsyncClient]:
    """Call the app in-process over httpx, then close its database pool and HTTP client."""
    app = app or create_app(make_settings())
    transport = ASGITransport(app=app, raise_app_exceptions=raise_app_exceptions)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    await app.state.engine.dispose()
    await app.state.http_client.aclose()
