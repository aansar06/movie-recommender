from pydantic import BaseModel, Field


class ErrorResponse(BaseModel):
    """The body of every error response (plan Section 11)."""

    code: str = Field(description="Stable, machine-readable error code, e.g. invalid_token.")
    message: str = Field(description="Human-readable explanation, safe to show to the user.")
