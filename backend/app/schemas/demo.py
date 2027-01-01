from pydantic import BaseModel


class DemoSessionResponse(BaseModel):
    """The two tokens `supabase.auth.setSession` needs (plan Section 13)."""

    access_token: str
    refresh_token: str
