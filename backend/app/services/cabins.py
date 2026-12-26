from datetime import UTC, date, datetime

from sqlalchemy import and_, exists, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Booking, BookingStatus, Cabin
from app.schemas.cabins import CabinCreate, CabinListParams, CabinUpdate
from app.services.pagination import paginate

NAME_INDEX = "uq_cabins_property_id_lower_name"


class CabinNotFoundError(AppError):
    status_code = 404
    code = "CABIN_NOT_FOUND"
    message = "Cabin not found"


class DiscountExceedsPriceError(AppError):
    status_code = 422
    code = "DISCOUNT_EXCEEDS_PRICE"
    message = "The discount can't be higher than the price"


class CabinNameTakenError(AppError):
    status_code = 409
    code = "CABIN_NAME_TAKEN"
    message = "A cabin with this name already exists (archived cabins keep their names)"


class CabinHasBookingsError(AppError):
    status_code = 409
    code = "CABIN_HAS_BOOKINGS"
    message = "The cabin has a guest staying or upcoming bookings; cancel them first"


# The only columns a list can be sorted by: the user's text never reaches
# getattr() or text().
SORTS = {
    "name": Cabin.name,
    "price": Cabin.regular_price - Cabin.discount,  # what the guest pays
    "capacity": Cabin.max_capacity,
}


async def list_cabins(
    session: AsyncSession, property_id: int, params: CabinListParams
) -> tuple[list[Cabin], int]:
    stmt = select(Cabin).where(Cabin.property_id == property_id)
    if params.status == "active":
        stmt = stmt.where(Cabin.archived_at.is_(None))
    elif params.status == "archived":
        stmt = stmt.where(Cabin.archived_at.is_not(None))
    if params.has_discount is True:
        stmt = stmt.where(Cabin.discount > 0)
    elif params.has_discount is False:
        stmt = stmt.where(Cabin.discount == 0)

    # The schema allows only known sorts, so the lookup can't fail.
    key = params.sort.removeprefix("-")
    sort_column = SORTS[key].desc() if params.sort.startswith("-") else SORTS[key]
    # id last: rows that tie on the sort key still have one fixed order, so
    # no row appears on two pages or on none.
    stmt = stmt.order_by(sort_column, Cabin.id)
    return await paginate(session, stmt, params)


async def update_cabin(
    session: AsyncSession, property_id: int, cabin_id: int, data: CabinUpdate
) -> Cabin:
    cabin = await get_cabin_for_update(session, property_id, cabin_id)
    changes = data.model_dump(exclude_unset=True)
    # Checked on the merged values: PATCH {"regular_price": 40} on a cabin with
    # a 50 discount must fail, though the request alone looks valid.
    new_price = changes.get("regular_price", cabin.regular_price)
    new_discount = changes.get("discount", cabin.discount)
    if new_discount > new_price:
        raise DiscountExceedsPriceError
    for key, value in changes.items():
        setattr(cabin, key, value)
    await _commit_or_name_taken(session)
    return cabin


async def _commit_or_name_taken(session: AsyncSession) -> None:
    # The name isn't checked first: two requests could both find it free.
    # The unique index decides. No rollback() here: get_session closes the
    # session, which discards the failed transaction.
    try:
        await session.commit()
    except IntegrityError as e:
        # Only the name index means "taken"; anything else is a real error.
        if NAME_INDEX not in str(e.orig):
            raise
        raise CabinNameTakenError from e


async def get_cabin_for_update(session: AsyncSession, property_id: int, cabin_id: int) -> Cabin:
    # Both ids: cabin_id alone would let hotel A edit hotel B's cabin. The lock
    # stops another request changing the row between our checks and our write.
    cabin = await session.scalar(
        select(Cabin)
        .where(Cabin.property_id == property_id, Cabin.id == cabin_id)
        .with_for_update()
    )
    if cabin is None:
        raise CabinNotFoundError
    return cabin


async def create_cabin(session: AsyncSession, property_id: int, data: CabinCreate) -> Cabin:
    if data.discount > data.regular_price:
        raise DiscountExceedsPriceError
    cabin = Cabin(property_id=property_id, **data.model_dump())
    session.add(cabin)
    await _commit_or_name_taken(session)
    return cabin


async def get_cabin(session: AsyncSession, property_id: int, cabin_id: int) -> Cabin:
    """Archived cabins included: old bookings still link to them."""
    cabin = await session.scalar(
        select(Cabin).where(Cabin.property_id == property_id, Cabin.id == cabin_id)
    )
    if cabin is None:
        raise CabinNotFoundError
    return cabin


async def archive_cabin(
    session: AsyncSession, property_id: int, cabin_id: int, today: date
) -> None:
    """Archive, never delete. Archiving twice keeps the first timestamp."""
    # create_booking locks the same row, so a booking can't slip in between
    # the check below and the archive.
    cabin = await get_cabin_for_update(session, property_id, cabin_id)
    if cabin.archived_at is None:
        if await _has_open_bookings(session, property_id, cabin_id, today):
            raise CabinHasBookingsError
        cabin.archived_at = datetime.now(UTC)
    await session.commit()


async def _has_open_bookings(
    session: AsyncSession, property_id: int, cabin_id: int, today: date
) -> bool:
    # A guest checked in is still there whatever the dates say (a late
    # check-out). An unconfirmed booking matters until its check-out day.
    open_booking = exists().where(
        Booking.property_id == property_id,
        Booking.cabin_id == cabin_id,
        or_(
            Booking.status == BookingStatus.CHECKED_IN,
            and_(Booking.status == BookingStatus.UNCONFIRMED, Booking.check_out > today),
        ),
    )
    return bool(await session.scalar(select(open_booking)))


async def restore_cabin(session: AsyncSession, property_id: int, cabin_id: int) -> Cabin:
    """Can't clash on the name: archived cabins keep theirs reserved."""
    cabin = await get_cabin_for_update(session, property_id, cabin_id)
    cabin.archived_at = None
    await session.commit()
    return cabin
