"""FastAPI application factory.

Run locally with `make api`, which calls `uvicorn --factory app.main:create_app`.
A factory (rather than a module-level `app`) lets tests build an app with their
own settings.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.api.v1.router import api_router
from app.core.errors import register_error_handlers
from app.core.jwks import JwksCache
from app.core.settings import Settings, get_settings
from app.db.session import create_engine


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    # Created here rather than at startup because creating an engine opens no
    # connection, so the app starts even while the database is down.
    engine = create_engine(settings)
    # One shared HTTP client, so connections to Supabase Auth are reused.
    http_client = httpx.AsyncClient()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        yield
        # Close pooled connections on shutdown.
        await engine.dispose()
        await http_client.aclose()

    app = FastAPI(title="Movie Recommender API", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.engine = engine
    # expire_on_commit=False: objects stay readable after commit without a
    # surprise extra query, which async sessions cannot run implicitly.
    app.state.session_factory = async_sessionmaker(engine, expire_on_commit=False)
    app.state.http_client = http_client
    # Signing keys are fetched on the first authenticated request, not at
    # startup, so the API starts even while Supabase Auth is down.
    app.state.jwks = JwksCache(
        settings.jwks_url,
        http_client,
        cache_seconds=settings.jwks_cache_seconds,
        min_refetch_seconds=settings.jwks_min_refetch_seconds,
        fetch_timeout_seconds=settings.jwks_fetch_timeout_seconds,
    )

    register_error_handlers(app)
    app.include_router(api_router)
    return app
