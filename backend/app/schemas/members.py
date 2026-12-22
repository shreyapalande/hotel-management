from datetime import datetime

from pydantic import BaseModel

from app.core.permissions import Role


class MemberResponse(BaseModel):
    user_id: int
    full_name: str
    email: str
    role: Role
    created_at: datetime  # when they joined the property


class MemberRoleUpdate(BaseModel):
    role: Role
