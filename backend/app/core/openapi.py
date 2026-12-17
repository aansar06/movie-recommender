"""Make the OpenAPI schema describe the error bodies the API really returns.

Every error is {"code", "message"} (plan Section 11), and the frontend's types
are generated from this schema (A38), so the schema must say so too.

- Routes list the errors they can return with `responses=`, using the helpers
  below, so the documentation sits next to the code that raises them.
- FastAPI adds a 422 to every route that takes parameters, describing its own
  {"detail": [...]} body. Our handler returns {"code", "message"} instead, so
  `use_error_shape_for_validation_errors` rewrites those entries.
"""

import json
from typing import Any

from fastapi import FastAPI

from app.schemas.errors import ErrorResponse

ERROR_SCHEMA_REF = "#/components/schemas/ErrorResponse"
# FastAPI's own validation-error models, unused once the 422s are rewritten.
FASTAPI_VALIDATION_SCHEMAS = ("HTTPValidationError", "ValidationError")


def error(description: str) -> dict[str, Any]:
    """One documented error response, for a route's `responses=`."""
    return {"model": ErrorResponse, "description": description}


# Any route can crash; UnhandledErrorMiddleware answers in the error shape.
INTERNAL_ERROR: dict[int | str, dict[str, Any]] = {
    500: error("Unexpected server error (`internal_error`).")
}


def use_error_shape_for_validation_errors(app: FastAPI) -> None:
    """Wrap `app.openapi` so generated 422 entries point at ErrorResponse."""
    generate = app.openapi

    def openapi() -> dict[str, Any]:
        if app.openapi_schema is None:
            schema = generate()  # FastAPI builds and caches the schema
            _rewrite_validation_errors(schema)
        assert app.openapi_schema is not None
        return app.openapi_schema

    app.openapi = openapi  # type: ignore[method-assign]


def _rewrite_validation_errors(schema: dict[str, Any]) -> None:
    for operations in schema.get("paths", {}).values():
        for operation in operations.values():
            response = operation.get("responses", {}).get("422")
            if response is not None:
                response["description"] = "Invalid request (`validation_error`)."
                response["content"] = {"application/json": {"schema": {"$ref": ERROR_SCHEMA_REF}}}

    components = schema.setdefault("components", {}).setdefault("schemas", {})
    components.setdefault("ErrorResponse", ErrorResponse.model_json_schema())
    for name in FASTAPI_VALIDATION_SCHEMAS:
        components.pop(name, None)
    # Fail loudly if FastAPI ever references them from somewhere else.
    text = json.dumps(schema)
    for name in FASTAPI_VALIDATION_SCHEMAS:
        assert f'/{name}"' not in text, f"{name} is still referenced in the schema"
