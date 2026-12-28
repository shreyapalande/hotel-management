from datetime import datetime, time
from decimal import Decimal
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)

from app.core.permissions import Permission, Role


def _check_timezone(value: str) -> str:
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError):  # ValueError: malformed keys like "../x"
        raise ValueError("Unknown timezone") from None
    return value


# IANA name such as "Europe/Berlin". 64 = properties.timezone's length.
Timezone = Annotated[str, Field(max_length=64), AfterValidator(_check_timezone)]
PropertyName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
]
# Upper limits are only here; the database enforces the lower ones.
Nights = Annotated[int, Field(ge=1, le=365)]
Guests = Annotated[int, Field(ge=1, le=50)]
# Matches NUMERIC(10, 2): 12.555 is a 422, not silently rounded.
Price = Annotated[Decimal, Field(ge=0, max_digits=10, decimal_places=2)]


def _check_local_time(value: time) -> time:
    # Pydantic accepts "15:00Z", and reads the number 54000 as 15:00 UTC.
    if value.tzinfo is not None:
        raise ValueError("Use the hotel's local time, without a timezone")
    # The form shows hours and minutes only, so it would hide these.
    if value.second or value.microsecond:
        raise ValueError("Use whole minutes")
    return value


# "15:00" or "15:00:00", in the hotel's own timezone.
LocalTime = Annotated[time, AfterValidator(_check_local_time)]


class PropertyCreate(BaseModel):
    name: PropertyName
    timezone: Timezone = "UTC"


class PropertySettingsUpdate(BaseModel):
    """PATCH body: send only the fields to change. Whether min_nights <=
    max_nights and check_out_time <= check_in_time is checked by the service,
    against the merged values."""

    # A misspelled field would otherwise give 200 and change nothing.
    model_config = ConfigDict(extra="forbid")

    name: PropertyName | None = None
    timezone: Timezone | None = None
    min_nights: Nights | None = None
    max_nights: Nights | None = None
    max_guests_per_booking: Guests | None = None
    breakfast_price: Price | None = None
    check_in_time: LocalTime | None = None
    check_out_time: LocalTime | None = None

    @field_validator("*")
    @classmethod
    def _no_explicit_null(cls, value: object) -> object:
        # None is only the "not sent" default, and defaults aren't validated,
        # so this runs only on values the client sent. An explicit null would
        # survive exclude_unset and hit a NOT NULL column (a 500).
        if value is None:
            raise ValueError("Cannot be null; leave the field out to keep its value")
        return value


class PropertyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    timezone: str
    min_nights: int
    max_nights: int
    max_guests_per_booking: int
    breakfast_price: Decimal  # JSON: a string such as "12.50", which is exact
    check_in_time: time  # JSON: "15:00:00", the hotel's local time
    check_out_time: time
    created_at: datetime


class PropertyListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    role: Role  # your role at this property


class PropertyAccessResponse(BaseModel):
    """GET /properties/{property_id}/me: what you may do at this property."""

    role: Role
    permissions: list[Permission]  # sorted
    assignable_roles: list[Role]  # highest first
