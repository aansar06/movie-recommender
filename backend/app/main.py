"""FastAPI application factory.

Run locally with `make api`, which calls `uvicorn --factory app.main:create_app`.
A factory (rather than a module-level `app`) lets tests build an app with their
own settings.
"""

from fastapi import FastAPI

from app.api.v1.router import api_router
from app.core.settings import Settings, get_settings


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    app = FastAPI(title="Movie Recommender API", version="0.1.0")
    app.state.settings = settings
    app.include_router(api_router)
    return app
