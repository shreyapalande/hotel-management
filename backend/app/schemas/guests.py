from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    StringConstraints,
    field_validator,
)

from app.schemas.pagination import PageParams

SearchText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]


class GuestListParams(PageParams):
    q: SearchText | None = None
    sort: Literal["name", "-name", "created_at", "-created_at"] = "name"


def _blank_to_none(value: object) -> object:
    # Only strings: anything else (123, a list) passes through untouched, so
    # the type check below rejects it with a 422 instead of this crashing.
    if isinstance(value, str):
        return value.strip() or None
    return value


# Blank is saved as NULL: Postgres allows many NULL emails under UNIQUE, but
# only one "". The lengths match the guests columns; notes is TEXT, so its
# limit is only here.
GuestName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
GuestEmail = Annotated[EmailStr | None, BeforeValidator(_blank_to_none)]
Phone = Annotated[
    Annotated[str, StringConstraints(max_length=50)] | None, BeforeValidator(_blank_to_none)
]
Nationality = Annotated[
    Annotated[str, StringConstraints(max_length=100)] | None, BeforeValidator(_blank_to_none)
]
Notes = Annotated[
    Annotated[str, StringConstraints(max_length=2000)] | None, BeforeValidator(_blank_to_none)
]


class GuestCreate(BaseModel):
    """The service lowercases the email, as register does."""

    model_config = ConfigDict(extra="forbid")

    full_name: GuestName
    email: GuestEmail = None
    phone: Phone = None
    nationality: Nationality = None
    notes: Notes = None


class GuestUpdate(BaseModel):
    """PATCH body: send only the fields to change. null clears an optional
    field; full_name can't be null."""

    model_config = ConfigDict(extra="forbid")

    full_name: GuestName | None = None
    email: GuestEmail = None
    phone: Phone = None
    nationality: Nationality = None
    notes: Notes = None

    @field_validator("full_name")
    @classmethod
    def _no_explicit_null(cls, value: object) -> object:
        # An explicit null would survive exclude_unset and hit the NOT NULL
        # column (a 500).
        if value is None:
            raise ValueError("Cannot be null; leave the field out to keep its value")
        return value


class GuestResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str | None
    phone: str | None
    nationality: str | None
    notes: str | None
    created_at: datetime
