from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status

from app.core.errors import AppError
from app.core.openapi import error
from app.schemas.auth import SignupRequest
from app.services.signup import SignupRateLimitedError, SignupService
from app.supabase_auth.admin import AuthAdminUnavailableError, InvalidEmailError

router = APIRouter(prefix="/auth", tags=["auth"])


def get_signup_service(request: Request) -> SignupService:
    service: SignupService = request.app.state.signup_service
    return service


def client_ip(request: Request) -> str:
    """The address the request came from.

    Behind Cloud Run's load balancer this is the proxy, not the visitor; using
    the forwarding header safely is an open question for Milestone 9 (A52).
    """
    return request.client.host if request.client else "unknown"


@router.post(
    "/signup",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        422: error("The email is not a valid address (`validation_error` or `invalid_email`)."),
        429: error("Too many sign-up requests (`rate_limited`). Includes `Retry-After`."),
        503: error("Supabase Auth is unreachable or not configured (`auth_unavailable`)."),
    },
)
async def signup(
    body: SignupRequest,
    request: Request,
    service: Annotated[SignupService, Depends(get_signup_service)],
) -> Response:
    """Make sure an email account exists, with no password (plan Section 21, A52).

    Answers 204 whether the account was created or already existed. The browser
    then requests a sign-in link, and the person chooses a password after
    opening it.
    """
    try:
        await service.request_signup(body.email, client_ip(request))
    except SignupRateLimitedError as exc:
        raise AppError(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "rate_limited",
            "Too many attempts. Wait a while, then try again.",
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from None
    except InvalidEmailError:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "invalid_email", "Enter a valid email address."
        ) from None
    except AuthAdminUnavailableError:
        raise AppError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "auth_unavailable",
            "Sign-up is temporarily unavailable. Try again shortly.",
        ) from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)
