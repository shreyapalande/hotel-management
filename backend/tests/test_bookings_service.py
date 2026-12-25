"""The bookings service, called directly. test_bookings_api.py checks the route.

The service takes `today` as an argument, so a fixed date is safe here (the
API tests count from the real today instead). The concurrency test is step 5.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import BookingStatus, Cabin, Guest, Property, User
from app.schemas.bookings import BookingCreate
from app.services.bookings import (
    BookingOverlapError,
    CabinArchivedError,
    CabinTooSmallError,
    create_booking,
    get_booking,
)
from app.services.cabins import CabinNotFoundError
from app.services.guests import GuestNotFoundError
from tests.factories import make_cabin, make_guest, make_property, make_user

TODAY = date(2027, 3, 1)


@dataclass
class World:
    owner: User
    prop: Property
    cabin: Cabin  # 200 - 50 discount, sleeps 2
    guest: Guest
    other_cabin: Cabin  # belongs to another property
    other_guest: Guest  # belongs to another property


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    owner = await make_user(db_session, "o@example.com")
    prop = await make_property(db_session, owner)
    prop.breakfast_price = Decimal("15.00")
    other = await make_property(db_session, await make_user(db_session, "x@example.com"), "Other")
    cabin = await make_cabin(
        db_session, prop, regular_price=Decimal("200.00"), discount=Decimal("50.00")
    )
    guest = await make_guest(db_session, prop, "Ann Lee")
    other_cabin = await make_cabin(db_session, other, "Other Cabin")
    other_guest = await make_guest(db_session, other, "Bob Other")
    await db_session.commit()  # releases the savepoint; the test still rolls back
    return World(owner, prop, cabin, guest, other_cabin, other_guest)


def _data(
    cabin: Cabin,
    guest: Guest,
    *,
    check_in: date = date(2027, 3, 10),
    check_out: date = date(2027, 3, 13),
    num_guests: int = 2,
    has_breakfast: bool = True,
) -> BookingCreate:
    return BookingCreate(
        cabin_id=cabin.id,
        guest_id=guest.id,
        check_in=check_in,
        check_out=check_out,
        num_guests=num_guests,
        has_breakfast=has_breakfast,
    )


async def test_create_copies_server_prices_and_owner(
    db_session: AsyncSession, world: World
) -> None:
    booking = await create_booking(
        db_session, world.prop, world.owner.id, _data(world.cabin, world.guest), TODAY
    )

    # (200 - 50) x 3 nights; breakfast 15 x 3 nights x 2 guests.
    assert booking.cabin_price == Decimal("450.00")
    assert booking.extras_price == Decimal("90.00")
    assert booking.total_price == Decimal("540.00")
    assert booking.property_id == world.prop.id
    assert booking.created_by == world.owner.id
    assert booking.status == BookingStatus.UNCONFIRMED

    loaded = await get_booking(db_session, world.prop.id, booking.id)
    assert loaded.cabin.name == "Cabin 1"
    assert loaded.guest.full_name == "Ann Lee"


async def test_overlapping_booking_is_409(db_session: AsyncSession, world: World) -> None:
    await create_booking(
        db_session, world.prop, world.owner.id, _data(world.cabin, world.guest), TODAY
    )

    with pytest.raises(BookingOverlapError):
        await create_booking(
            db_session,
            world.prop,
            world.owner.id,
            _data(
                world.cabin,
                world.guest,
                check_in=date(2027, 3, 12),
                check_out=date(2027, 3, 14),
            ),
            TODAY,
        )


async def test_other_database_errors_are_not_reported_as_overlap(
    db_session: AsyncSession, world: World
) -> None:
    # A user id that doesn't exist: the commit fails on the created_by FK, a
    # real IntegrityError that has nothing to do with the dates. It must
    # surface as itself (a 500), not as "the cabin is already booked".
    with pytest.raises(IntegrityError) as exc:
        await create_booking(db_session, world.prop, -1, _data(world.cabin, world.guest), TODAY)
    assert "fk_bookings_created_by_users" in str(exc.value)


async def test_more_guests_than_the_cabin_sleeps_is_422(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(CabinTooSmallError) as exc:
        await create_booking(
            db_session,
            world.prop,
            world.owner.id,
            _data(world.cabin, world.guest, num_guests=3),
            TODAY,
        )
    assert exc.value.status_code == 422
    assert exc.value.message == "The cabin sleeps at most 2 guests"


async def test_guest_from_another_property_is_404(db_session: AsyncSession, world: World) -> None:
    with pytest.raises(GuestNotFoundError):
        await create_booking(
            db_session, world.prop, world.owner.id, _data(world.cabin, world.other_guest), TODAY
        )


async def test_cabin_from_another_property_is_404(db_session: AsyncSession, world: World) -> None:
    with pytest.raises(CabinNotFoundError):
        await create_booking(
            db_session, world.prop, world.owner.id, _data(world.other_cabin, world.guest), TODAY
        )


async def test_archived_cabin_is_409(db_session: AsyncSession, world: World) -> None:
    world.cabin.archived_at = datetime.now(UTC)
    await db_session.commit()

    with pytest.raises(CabinArchivedError) as exc:
        await create_booking(
            db_session, world.prop, world.owner.id, _data(world.cabin, world.guest), TODAY
        )
    assert exc.value.status_code == 409
