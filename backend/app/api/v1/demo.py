from typing import Annotated

from fastapi import APIRouter, Depends, Request, status

from app.api.v1.client_ip import client_ip
from app.core.errors import AppError
from app.core.openapi import error
from app.repositories.demo_lock import DemoDatabaseUnavailableError, DemoTurnBusyError
from app.schemas.demo import DemoSessionResponse
from app.services.demo import DemoRateLimitedError, DemoService
from app.supabase_auth.admin import AuthAdminUnavailableError

router = APIRouter(prefix="/demo", tags=["demo"])

UNAVAILABLE_MESSAGE = "The demo is temporarily unavailable. Try again shortly."


def get_demo_service(request: Request) -> DemoService:
    service: DemoService = request.app.state.demo_service
    return service


@router.post(
    "/session",
    responses={
        429: error("Too many demo requests (`rate_limited`). Includes `Retry-After`."),
        503: error(
            "Supabase Auth or the database is unreachable or not configured "
            "(`demo_unavailable`), or other demo clicks kept it busy (`demo_busy`)."
        ),
    },
)
async def demo_session(
    request: Request,
    service: Annotated[DemoService, Depends(get_demo_service)],
) -> DemoSessionResponse:
    """Reset the demo account and return a session for it (plan Section 13, A56).

    The browser passes both tokens to `supabase.auth.setSession`.
    """
    try:
        tokens = await service.start_session(client_ip(request))
    except DemoRateLimitedError as exc:
        raise AppError(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "rate_limited",
            "Too many attempts. Wait a while, then try again.",
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from None
    except DemoTurnBusyError:
        raise AppError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "demo_busy",
            "The demo is busy right now. Try again in a moment.",
        ) from None
    except (AuthAdminUnavailableError, DemoDatabaseUnavailableError):
        raise AppError(
            status.HTTP_503_SERVICE_UNAVAILABLE, "demo_unavailable", UNAVAILABLE_MESSAGE
        ) from None
    return DemoSessionResponse(access_token=tokens.access_token, refresh_token=tokens.refresh_token)
