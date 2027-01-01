"""Collects every v1 router under the `/api/v1` prefix."""

from fastapi import APIRouter

from app.api.v1 import auth, demo, health, me
from app.core.openapi import INTERNAL_ERROR

api_router = APIRouter(prefix="/api/v1", responses=INTERNAL_ERROR)
api_router.include_router(health.router)
api_router.include_router(me.router)
api_router.include_router(auth.router)
api_router.include_router(demo.router)
