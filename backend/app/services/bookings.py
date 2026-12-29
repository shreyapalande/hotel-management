from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import ColumnElement, and_, exists, or_, select
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.dates import today_in
from app.core.errors import AppError
from app.models import HOLDS_CABIN, Booking, BookingStatus, Cabin, Property
from app.schemas.bookings import AvailabilityParams, BookingCreate, BookingListParams
from app.services.cabins import get_cabin_for_update
from app.services.guests import get_guest
from app.services.pagination import paginate
from app.services.pricing import StayPrice, price_breakfast, price_stay

OVERLAP_CONSTRAINT = "ex_bookings_no_overlap"
CHECKED_IN_INDEX = "uq_bookings_cabin_checked_in"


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


class InvalidStatusError(AppError):
    status_code = 409
    code = "INVALID_STATUS"
    message = "The booking's status doesn't allow this"


class TooEarlyError(AppError):
    status_code = 409
    code = "TOO_EARLY"
    message = "The stay hasn't started yet"


class StayEndedError(AppError):
    status_code = 409
    code = "STAY_ENDED"
    message = "The stay has already ended"


class TotalChangedError(AppError):
    status_code = 409
    code = "TOTAL_CHANGED"
    message = "The amount paid doesn't match the total"


class CabinOccupiedError(AppError):
    status_code = 409
    code = "CABIN_OCCUPIED"
    message = "The cabin still has a guest checked in"


# The only columns a list can be sorted by: the user's text never reaches
# getattr() or text().
SORTS = {
    "check_in": Booking.check_in,
    "total": Booking.total_price,
}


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


async def list_available_cabins(
    session: AsyncSession, property_id: int, check_in: date, check_out: date, num_guests: int
) -> list[Cabin]:
    """Call validate_stay first: this trusts the dates."""
    # "some booking that holds this cabin overlaps these dates": the same rule
    # as ex_bookings_no_overlap, so every cabin offered can be booked.
    taken = exists().where(
        Booking.cabin_id == Cabin.id,
        Booking.status.in_(HOLDS_CABIN),
        Booking.stay.overlaps(Range(check_in, check_out, bounds="[)")),
    )
    stmt = (
        select(Cabin)
        .where(
            Cabin.property_id == property_id,
            Cabin.archived_at.is_(None),
            Cabin.max_capacity >= num_guests,
            ~taken,
        )
        .order_by(Cabin.name, Cabin.id)
    )
    return list((await session.scalars(stmt)).all())


async def check_availability(
    session: AsyncSession, prop: Property, params: AvailabilityParams, today: date
) -> list[tuple[Cabin, StayPrice]]:
    """Free cabins with their finished price."""
    # The same rules and pricing as create_booking, so the preview can't
    # drift from what the booking will cost.
    validate_stay(prop, params.check_in, params.check_out, params.num_guests, today)
    cabins = await list_available_cabins(
        session, prop.id, params.check_in, params.check_out, params.num_guests
    )
    return [
        (
            cabin,
            price_stay(
                cabin,
                prop,
                params.check_in,
                params.check_out,
                params.num_guests,
                params.has_breakfast,
            ),
        )
        for cabin in cabins
    ]


async def list_bookings(
    session: AsyncSession, property_id: int, params: BookingListParams
) -> tuple[list[Booking], int]:
    """With cabin and guest loaded, for BookingResponse."""
    stmt = (
        select(Booking)
        .where(Booking.property_id == property_id)
        .options(selectinload(Booking.cabin), selectinload(Booking.guest))
    )
    if params.status is not None:
        stmt = stmt.where(Booking.status == params.status)
    if params.cabin_id is not None:
        stmt = stmt.where(Booking.cabin_id == params.cabin_id)
    if params.guest_id is not None:
        stmt = stmt.where(Booking.guest_id == params.guest_id)
    if params.date_from is not None or params.date_to is not None:
        # "Touches the period": overlap, not "check_in is inside it", so a stay
        # that began before date_from is listed. '[]' because both ends are
        # whole days the user picked; a missing end is unbounded.
        period = Range(params.date_from, params.date_to, bounds="[]")
        stmt = stmt.where(Booking.stay.overlaps(period))

    # The schema allows only known sorts, so the lookup can't fail.
    key = params.sort.removeprefix("-")
    sort_column = SORTS[key].desc() if params.sort.startswith("-") else SORTS[key]
    # id last: rows that tie on the sort key keep one fixed order across pages.
    stmt = stmt.order_by(sort_column, Booking.id)
    return await paginate(session, stmt, params)


async def cancel_booking(session: AsyncSession, property_id: int, booking_id: int) -> Booking:
    """Only an unconfirmed booking, past ones (no-shows) included."""
    # Both ids, as in get_booking. The lock makes two cancels at once end as
    # one 200 and one 409, instead of both reading "unconfirmed".
    booking = await session.scalar(
        select(Booking)
        .where(Booking.property_id == property_id, Booking.id == booking_id)
        .with_for_update()
    )
    if booking is None:
        raise BookingNotFoundError
    if booking.status != BookingStatus.UNCONFIRMED:
        raise InvalidStatusError(
            f"Only unconfirmed bookings can be cancelled; this one is {booking.status.value}"
        )
    # The dates are free again at once: the exclusion constraint and
    # availability only look at bookings that hold the cabin.
    booking.status = BookingStatus.CANCELLED
    await session.commit()
    return booking


@dataclass(frozen=True)
class CheckInPrices:
    total: Decimal
    # None when breakfast is already included: there is nothing to add.
    breakfast_extra: Decimal | None
    total_with_breakfast: Decimal | None


async def quote_check_in(session: AsyncSession, prop: Property, booking_id: int) -> CheckInPrices:
    """Prices only, whatever the status or day: check_in decides those."""
    booking = await get_booking(session, prop.id, booking_id)
    if booking.has_breakfast:
        return CheckInPrices(booking.total_price, None, None)
    # The same function as check_in, so the two amounts can't drift apart.
    extra = price_breakfast(prop, booking.check_in, booking.check_out, booking.num_guests)
    return CheckInPrices(booking.total_price, extra, booking.total_price + extra)


async def check_in(
    session: AsyncSession,
    prop: Property,
    booking_id: int,
    *,
    add_breakfast: bool,
    amount_paid: Decimal,
    now: datetime,
) -> Booking:
    # Only the cabin's id, and no lock: the cabin must be locked first, in the
    # same order as create_booking, or the two can deadlock. The booking itself
    # is read below, once its own lock guarantees that it is up to date.
    cabin_id = await session.scalar(
        select(Booking.cabin_id).where(Booking.property_id == prop.id, Booking.id == booking_id)
    )
    if cabin_id is None:
        raise BookingNotFoundError
    await get_cabin_for_update(session, prop.id, cabin_id)

    # Two check-ins at once: the second waits at the cabin lock above. This lock
    # is against cancel_booking and check_out, which lock only the booking.
    booking = await session.scalar(
        select(Booking)
        .where(Booking.property_id == prop.id, Booking.id == booking_id)
        .with_for_update()
    )
    if booking is None:
        raise BookingNotFoundError
    if booking.status != BookingStatus.UNCONFIRMED:
        raise InvalidStatusError(
            f"Only unconfirmed bookings can be checked in; this one is {booking.status.value}"
        )

    today = today_in(prop.timezone, now)
    if today < booking.check_in:
        raise TooEarlyError(f"The stay begins on {booking.check_in.isoformat()}")
    if today >= booking.check_out:
        raise StayEndedError(f"The stay ended on {booking.check_out.isoformat()}")

    # Not price_stay: it would use the cabin's price of today and change what
    # the guest agreed to. Only breakfast is new.
    adds_breakfast = add_breakfast and not booking.has_breakfast
    breakfast = (
        price_breakfast(prop, booking.check_in, booking.check_out, booking.num_guests)
        if adds_breakfast
        else Decimal("0.00")
    )
    total = booking.total_price + breakfast
    # Before any change to the booking, so a refusal leaves it as it was.
    if amount_paid != total:
        raise TotalChangedError(f"The total is {total}, but the amount paid is {amount_paid}")

    if adds_breakfast:
        booking.has_breakfast = True
        booking.extras_price += breakfast
        booking.total_price = total
    booking.status = BookingStatus.CHECKED_IN
    booking.is_paid = True
    booking.checked_in_at = now
    await _commit_or_occupied(session)
    return booking


async def _commit_or_occupied(session: AsyncSession) -> None:
    try:
        await session.commit()
    except IntegrityError as e:
        # Only this index means "someone is still in the cabin".
        if CHECKED_IN_INDEX not in str(e.orig):
            raise
        raise CabinOccupiedError from e


async def check_out(
    session: AsyncSession, prop: Property, booking_id: int, *, now: datetime
) -> Booking:
    """On any day, early or late. The dates and prices stay as booked."""
    booking = await session.scalar(
        select(Booking)
        .where(Booking.property_id == prop.id, Booking.id == booking_id)
        .with_for_update()
    )
    if booking is None:
        raise BookingNotFoundError
    if booking.status != BookingStatus.CHECKED_IN:
        raise InvalidStatusError(
            f"Only checked-in bookings can be checked out; this one is {booking.status.value}"
        )
    booking.status = BookingStatus.CHECKED_OUT
    booking.checked_out_at = now
    await session.commit()
    return booking


def arriving_on(today: date) -> ColumnElement[bool]:
    """Who can still check in: late arrivals too, until their check-out day."""
    return and_(
        Booking.status == BookingStatus.UNCONFIRMED,
        Booking.check_in <= today,
        Booking.check_out > today,
    )


@dataclass(frozen=True)
class TodayBoard:
    date: date
    arrivals: list[Booking]
    departures: list[Booking]
    staying: list[Booking]


async def list_today(session: AsyncSession, prop: Property, today: date) -> TodayBoard:
    """Who arrives, leaves and stays on the hotel's current day. With cabin and
    guest loaded, for BookingResponse."""
    # No dates: a guest who should have left yesterday is still in the cabin.
    in_house = Booking.status == BookingStatus.CHECKED_IN

    # No pages: a cabin has at most one booking in each group. Arriving stays
    # all include tonight, so ex_bookings_no_overlap allows one per cabin;
    # uq_bookings_cabin_checked_in allows one guest in house.
    stmt = (
        select(Booking)
        .join(Booking.cabin)
        .where(Booking.property_id == prop.id, or_(arriving_on(today), in_house))
        .options(selectinload(Booking.cabin), selectinload(Booking.guest))
        .order_by(Cabin.name, Booking.id)
    )
    bookings = (await session.scalars(stmt)).all()

    arrivals = [b for b in bookings if b.status == BookingStatus.UNCONFIRMED]
    guests_in = [b for b in bookings if b.status == BookingStatus.CHECKED_IN]
    return TodayBoard(
        date=today,
        arrivals=arrivals,
        departures=[b for b in guests_in if b.check_out <= today],
        staying=[b for b in guests_in if b.check_out > today],
    )
