"""One error shape for every response: {"code": "...", "message": "..."} (plan Section 11).

`AppError` is raised by our own code. The other handlers convert FastAPI's and
Starlette's built-in errors (unknown route, invalid input, unexpected crash) to
the same shape, so the frontend only ever has to parse one format.
"""

import logging
from collections.abc import Mapping
from http import HTTPStatus

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)


class AppError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        *,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        # Extra response headers, such as WWW-Authenticate on a 401.
        self.headers = dict(headers or {})


def error_response(
    status_code: int, code: str, message: str, headers: Mapping[str, str] | None = None
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code, content={"code": code, "message": message}, headers=headers
    )


def code_for_status(status_code: int) -> str:
    """Derive a code from the standard reason phrase, e.g. 404 -> "not_found"."""
    return HTTPStatus(status_code).phrase.lower().replace(" ", "_").replace("-", "_")


async def handle_app_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, AppError)
    return error_response(exc.status_code, exc.code, exc.message, exc.headers)


async def handle_http_exception(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    return error_response(exc.status_code, code_for_status(exc.status_code), str(exc.detail))


async def handle_validation_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)
    first = exc.errors()[0]
    location = ".".join(str(part) for part in first["loc"])
    return error_response(
        status.HTTP_422_UNPROCESSABLE_CONTENT, "validation_error", f"{location}: {first['msg']}"
    )


async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error", exc_info=exc)
    # Never echo the exception text: it can contain internal details.
    return error_response(
        status.HTTP_500_INTERNAL_SERVER_ERROR, "internal_error", "Something went wrong."
    )


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, handle_app_error)
    app.add_exception_handler(StarletteHTTPException, handle_http_exception)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(Exception, handle_unexpected_error)
