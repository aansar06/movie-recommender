from fastapi import APIRouter, Request

from app.core.auth import AUTH_ERRORS, CurrentUserDep
from app.schemas.me import MeResponse

router = APIRouter(tags=["me"], responses=AUTH_ERRORS)


@router.get("/me")
async def me(user: CurrentUserDep, request: Request) -> MeResponse:
    """The signed-in user's id, taken from the verified token (plan Section 20, Milestone 2).

    A test route for the auth dependency; later endpoints under /me build on it.
    `is_demo` tells the frontend this is the shared demo account (A56).
    """
    demo_user_id = request.app.state.settings.demo_user_id
    return MeResponse(user_id=user.id, is_demo=user.id == demo_user_id)
