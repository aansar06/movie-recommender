from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.session import get_session
from app.schemas.health import HealthResponse
from app.services.health import database_is_reachable

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(session: Annotated[AsyncSession, Depends(get_session)]) -> HealthResponse:
    """Liveness plus a database check (plan Section 11).

    Do not use this as Cloud Run's liveness probe: a brief database outage would
    then restart healthy containers. Cloud Run's default startup check is enough.
    """
    if not await database_is_reachable(session):
        raise AppError(
            status.HTTP_503_SERVICE_UNAVAILABLE, "database_unavailable", "Database unreachable."
        )
    return HealthResponse(status="ok")
