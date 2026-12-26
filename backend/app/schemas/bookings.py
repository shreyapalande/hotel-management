from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator

from app.models import BookingStatus
from app.schemas.guests import Notes
from app.schemas.pagination import PageParams

# A Literal, so an unknown sort is a 422 before the service sees it.
BookingSort = Literal["check_in", "-check_in", "total", "-total"]


class BookingListParams(PageParams):
    """date_from and date_to are inclusive days: a booking is listed when its
    stay touches any of them, including one that began before date_from.
    Either may be left out for an open-ended period."""

    status: BookingStatus | None = None
    cabin_id: int | None = None
    guest_id: int | None = None
    date_from: date | None = None
    date_to: date | None = None
    sort: BookingSort = "-check_in"

    @field_validator("date_to")
    @classmethod
    def _not_before_date_from(cls, value: date | None, info: ValidationInfo) -> date | None:
        # On the field, not the model, so the 422 names date_to for the form.
        date_from = info.data.get("date_from")
        if value is not None and date_from is not None and value < date_from:
            raise ValueError("Can't be before date_from")
        return value


class AvailabilityParams(BaseModel):
    model_config = ConfigDict(extra="forbid")

    check_in: date
    check_out: date
    num_guests: int = Field(ge=1)
    has_breakfast: bool = False


class AvailableCabin(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    max_capacity: int
    image_url: str | None


class AvailabilityItem(BaseModel):
    """A free cabin with the finished price: the frontend shows these numbers
    and never multiplies money itself."""

    cabin: AvailableCabin
    nights: int
    cabin_price: Decimal
    extras_price: Decimal
    total_price: Decimal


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


class CheckInQuote(BaseModel):
    """What to charge at check-in, so the frontend never adds up money itself.
    Both breakfast fields are null when breakfast is already included."""

    model_config = ConfigDict(from_attributes=True)

    total: Decimal
    breakfast_extra: Decimal | None
    total_with_breakfast: Decimal | None


class CheckInRequest(BaseModel):
    """amount_paid is what staff took from the guest, not a price to set: it
    must equal the server's total, or nothing happens."""

    model_config = ConfigDict(extra="forbid")

    add_breakfast: bool = False
    # As wide as bookings.total_price.
    amount_paid: Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=2)]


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


class TodayResponse(BaseModel):
    """Not paged: each list holds at most one booking per cabin."""

    model_config = ConfigDict(from_attributes=True)

    # The hotel's date, for the page to show instead of the browser's own.
    date: date
    arrivals: list[BookingResponse]
    departures: list[BookingResponse]
    staying: list[BookingResponse]
