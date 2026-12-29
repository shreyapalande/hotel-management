from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

from app.core.permissions import Role

# The upper limit also caps how much Argon2 work one request can cause.
NewPassword = Annotated[str, Field(min_length=8, max_length=128)]


class RegisterRequest(BaseModel):
    email: EmailStr  # email-validator also enforces the 254-char limit of users.email
    password: NewPassword
    full_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
    ]


class LoginRequest(BaseModel):
    email: EmailStr
    # No 8-char minimum here: a wrong login always gets the same
    # "incorrect email or password", and the form doesn't reveal the password rules.
    password: Annotated[str, Field(min_length=1, max_length=128)]


class DemoLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Role


class DemoStatusResponse(BaseModel):
    enabled: bool


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    # str, not EmailStr: that would refuse the demo users' .invalid address.
    email: str
    full_name: str
    is_demo: bool
    created_at: datetime
