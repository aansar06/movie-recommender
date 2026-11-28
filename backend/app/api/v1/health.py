from fastapi import APIRouter

from app.schemas.health import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health")
async def health() -> HealthResponse:
    """Liveness check. Subtask 1.4 adds a database check (plan Section 11)."""
    return HealthResponse(status="ok")
