from datetime import date

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import AppError
from app.models import Booking, Property
from app.schemas.bookings import BookingCreate
from app.services.cabins import get_cabin_for_update
from app.services.guests import get_guest
from app.services.pricing import price_stay

OVERLAP_CONSTRAINT = "ex_bookings_no_overlap"


class CheckoutInvalidError(AppError):
    status_code = 422
    code = "CHECKOUT_INVALID"
    message = "Check-out must be after check-in"


class CheckinInPastError(AppError):
    status_code = 422
    code = "CHECKIN_IN_PAST"
    message = "Check-in can't be in the past"


class NightsBelowMinimumError(AppError):
    status_code = 422
    code = "NIGHTS_BELOW_MINIMUM"
    message = "The stay is shorter than the property's minimum nights"


class NightsAboveMaximumError(AppError):
    status_code = 422
    code = "NIGHTS_ABOVE_MAXIMUM"
    message = "The stay is longer than the property's maximum nights"


class GuestsAboveMaximumError(AppError):
    status_code = 422
    code = "GUESTS_ABOVE_MAXIMUM"
    message = "The number of guests exceeds the property's maximum per booking"


class CabinArchivedError(AppError):
    status_code = 409
    code = "CABIN_ARCHIVED"
    message = "The cabin is archived and can't be booked"


class CabinTooSmallError(AppError):
    status_code = 422
    code = "CABIN_TOO_SMALL"
    message = "The cabin's capacity is smaller than the number of guests"


class BookingNotFoundError(AppError):
    status_code = 404
    code = "BOOKING_NOT_FOUND"
    message = "Booking not found"


class BookingOverlapError(AppError):
    status_code = 409
    code = "BOOKING_OVERLAP"
    message = "The cabin is already booked for the requested dates"


def _plural(count: int, word: str) -> str:
    """_plural(1, "night") -> "1 night", _plural(2, "night") -> "2 nights"."""
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def validate_stay(
    prop: Property, check_in: date, check_out: date, num_guests: int, today: date
) -> None:
    if check_out <= check_in:
        raise CheckoutInvalidError()

    if check_in < today:
        raise CheckinInPastError()

    nights = (check_out - check_in).days
    if nights < prop.min_nights:
        raise NightsBelowMinimumError(f"The minimum stay is {_plural(prop.min_nights, 'night')}")
    if nights > prop.max_nights:
        raise NightsAboveMaximumError(f"The maximum stay is {_plural(prop.max_nights, 'night')}")
    if num_guests > prop.max_guests_per_booking:
        raise GuestsAboveMaximumError(
            f"The maximum is {_plural(prop.max_guests_per_booking, 'guest')} per booking"
        )


async def create_booking(
    session: AsyncSession, prop: Property, user_id: int, data: BookingCreate, today: date
) -> Booking:
    # Cheap checks first: a bad request never takes the lock.
    validate_stay(prop, data.check_in, data.check_out, data.num_guests, today)

    # The lock makes a racing request wait here, so it ends with our 409
    # instead of a deadlock between two inserts. It also stops the cabin
    # being archived or repriced between these checks and the insert.
    # Raises the 404 for a missing cabin or one from another property.
    cabin = await get_cabin_for_update(session, prop.id, data.cabin_id)
    if cabin.archived_at is not None:
        raise CabinArchivedError
    if data.num_guests > cabin.max_capacity:
        raise CabinTooSmallError(f"The cabin sleeps at most {_plural(cabin.max_capacity, 'guest')}")

    # Only for its 404: the composite FK would also stop another hotel's
    # guest, but as a 500.
    await get_guest(session, prop.id, data.guest_id)

    price = price_stay(
        cabin, prop, data.check_in, data.check_out, data.num_guests, data.has_breakfast
    )
    booking = Booking(
        property_id=prop.id,
        cabin_id=cabin.id,
        guest_id=data.guest_id,
        check_in=data.check_in,
        check_out=data.check_out,
        num_guests=data.num_guests,
        has_breakfast=data.has_breakfast,
        notes=data.notes,
        cabin_price=price.cabin_price,
        extras_price=price.extras_price,
        total_price=price.total_price,
        created_by=user_id,
    )
    session.add(booking)
    # No "is it free?" query first: that is the race. The constraint decides.
    await _commit_or_overlap(session)
    return booking


async def get_booking(session: AsyncSession, property_id: int, booking_id: int) -> Booking:
    """With cabin and guest loaded, for BookingResponse."""
    # Both ids: booking_id alone would let hotel A read hotel B's booking.
    booking = await session.scalar(
        select(Booking)
        .where(Booking.property_id == property_id, Booking.id == booking_id)
        .options(selectinload(Booking.cabin), selectinload(Booking.guest))
    )
    if booking is None:
        raise BookingNotFoundError
    return booking


async def _commit_or_overlap(session: AsyncSession) -> None:
    # No rollback() here: get_session closes the session, which discards the
    # failed transaction.
    try:
        await session.commit()
    except IntegrityError as e:
        # Only the overlap constraint means "taken"; anything else is a real error.
        if OVERLAP_CONSTRAINT not in str(e.orig):
            raise
        raise BookingOverlapError from e
