from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from app.models import BookingStatus
from app.schemas.guests import Notes


class BookingCreate(BaseModel):
    """No price fields: the server calculates them, and extra="forbid" turns
    a sent total_price into a 422."""

    model_config = ConfigDict(extra="forbid")

    cabin_id: int
    guest_id: int
    check_in: date
    check_out: date
    num_guests: int = Field(ge=1)
    has_breakfast: bool = False
    # Same rules as guest notes: at most 2000 characters, blank saved as NULL.
    notes: Notes = None


class BookingCabin(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class BookingGuest(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    # Read from Guest.full_name, sent as "name".
    name: str = Field(validation_alias="full_name")


class BookingResponse(BaseModel):
    """Needs booking.cabin and booking.guest loaded (selectinload): reading
    an unloaded relationship in async code raises MissingGreenlet."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    cabin: BookingCabin
    guest: BookingGuest
    check_in: date
    check_out: date
    num_guests: int
    status: BookingStatus
    has_breakfast: bool
    cabin_price: Decimal  # JSON: a string such as "450.00", which is exact
    extras_price: Decimal
    total_price: Decimal
    is_paid: bool
    notes: str | None
    checked_in_at: datetime | None
    checked_out_at: datetime | None
    created_at: datetime
    updated_at: datetime
