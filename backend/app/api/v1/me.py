from fastapi import APIRouter

from app.core.auth import AUTH_ERRORS, CurrentUserDep
from app.schemas.me import MeResponse

router = APIRouter(tags=["me"], responses=AUTH_ERRORS)


@router.get("/me")
async def me(user: CurrentUserDep) -> MeResponse:
    """The signed-in user's id, taken from the verified token (plan Section 20, Milestone 2).

    A test route for the auth dependency; later endpoints under /me build on it.
    """
    return MeResponse(user_id=user.id)
