from uuid import UUID

from pydantic import BaseModel


class MeResponse(BaseModel):
    user_id: UUID
    # The shared demo account (A56): the frontend hides what it must not use,
    # such as Delete account.
    is_demo: bool
