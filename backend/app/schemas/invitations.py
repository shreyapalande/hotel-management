from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.core.permissions import Role


class InvitationCreate(BaseModel):
    email: EmailStr
    # Any role is accepted here; the service decides which you may grant
    # (403 ROLE_NOT_ASSIGNABLE, also for "owner"), so the rule lives in one place.
    role: Role


class InvitationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    role: Role
    invited_by: int | None
    expires_at: datetime
    created_at: datetime


class InvitationCreatedResponse(InvitationResponse):
    # The only response that ever contains the plain token.
    token: str


class InvitationTokenRequest(BaseModel):
    # Sent in the body, never in a URL, so it stays out of access logs. Real
    # tokens are 43 chars; the limit stops huge inputs being hashed.
    token: Annotated[str, Field(min_length=1, max_length=100)]


class InvitationPreviewResponse(BaseModel):
    property_name: str
    role: Role
    email: str
    expires_at: datetime


class InvitationAcceptResponse(BaseModel):
    property_id: int
    role: Role
