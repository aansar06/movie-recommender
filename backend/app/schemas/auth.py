from pydantic import BaseModel, Field

# A light shape check only; Supabase Auth makes the full check (A52).
EMAIL_PATTERN = r"^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$"


class SignupRequest(BaseModel):
    # 254 characters is the longest address SMTP can deliver to (RFC 5321).
    email: str = Field(pattern=EMAIL_PATTERN, max_length=254, examples=["you@example.com"])
