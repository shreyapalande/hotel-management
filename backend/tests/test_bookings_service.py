"""The bookings service, called directly. test_bookings_api.py checks the route.

The service takes `today` as an argument, so a fixed date is safe here (the
API tests count from the real today instead). The concurrency test is step 5.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import pytest
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Booking, BookingStatus, Cabin, Guest, Property, User
from app.schemas.bookings import AvailabilityParams, BookingCreate, BookingListParams
from app.schemas.cabins import CabinUpdate
from app.services.bookings import (
    BookingNotFoundError,
    BookingOverlapError,
    CabinArchivedError,
    CabinTooSmallError,
    CheckoutInvalidError,
    InvalidStatusError,
    cancel_booking,
    check_availability,
    create_booking,
    get_booking,
    list_bookings,
)
from app.services.cabins import CabinNotFoundError, update_cabin
from app.services.guests import GuestNotFoundError
from tests.factories import make_booking, make_cabin, make_guest, make_property, make_user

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


async def test_a_cabin_price_change_leaves_existing_bookings_alone(
    db_session: AsyncSession, world: World
) -> None:
    booking = await create_booking(
        db_session, world.prop, world.owner.id, _data(world.cabin, world.guest), TODAY
    )

    await update_cabin(
        db_session,
        world.prop.id,
        world.cabin.id,
        CabinUpdate(regular_price=Decimal("400.00"), discount=Decimal("0.00")),
    )

    # Read from the table, not the booking object in the session: the prices
    # were copied onto the row, so nothing should have recalculated them.
    prices = (
        await db_session.execute(
            select(Booking.cabin_price, Booking.extras_price, Booking.total_price).where(
                Booking.id == booking.id
            )
        )
    ).one()
    assert tuple(prices) == (Decimal("450.00"), Decimal("90.00"), Decimal("540.00"))


# --- availability ---


async def _free(
    db: AsyncSession,
    world: World,
    check_in: date,
    check_out: date,
    num_guests: int = 1,
) -> list[str]:
    """Names of the free cabins."""
    params = AvailabilityParams(check_in=check_in, check_out=check_out, num_guests=num_guests)
    rows = await check_availability(db, world.prop, params, TODAY)
    return [cabin.name for cabin, _ in rows]


async def test_a_booked_cabin_is_not_free_for_overlapping_dates(
    db_session: AsyncSession, world: World
) -> None:
    await make_cabin(db_session, world.prop, "Cabin 2")
    await make_booking(
        db_session,
        world.cabin,
        world.guest,
        check_in=date(2027, 3, 10),
        check_out=date(2027, 3, 12),
    )

    # Shares the night of the 11th.
    assert await _free(db_session, world, date(2027, 3, 11), date(2027, 3, 13)) == ["Cabin 2"]


async def test_a_cabin_is_free_again_on_its_check_out_day(
    db_session: AsyncSession, world: World
) -> None:
    await make_booking(
        db_session,
        world.cabin,
        world.guest,
        check_in=date(2027, 3, 10),
        check_out=date(2027, 3, 12),
    )

    assert await _free(db_session, world, date(2027, 3, 12), date(2027, 3, 14)) == ["Cabin 1"]


async def test_a_cabin_is_free_until_the_next_guest_arrives(
    db_session: AsyncSession, world: World
) -> None:
    # The mirror case: the new stay ends on the day a booked one begins. This
    # is where '[]' instead of '[)' in the requested range would show.
    await make_booking(
        db_session,
        world.cabin,
        world.guest,
        check_in=date(2027, 3, 12),
        check_out=date(2027, 3, 14),
    )

    assert await _free(db_session, world, date(2027, 3, 10), date(2027, 3, 12)) == ["Cabin 1"]


async def test_a_cancelled_booking_does_not_block_the_cabin(
    db_session: AsyncSession, world: World
) -> None:
    await make_booking(
        db_session,
        world.cabin,
        world.guest,
        check_in=date(2027, 3, 10),
        check_out=date(2027, 3, 12),
        status=BookingStatus.CANCELLED,
    )

    assert await _free(db_session, world, date(2027, 3, 10), date(2027, 3, 12)) == ["Cabin 1"]


async def test_a_cabin_is_taken_until_check_out_then_free_and_bookable(
    db_session: AsyncSession, world: World
) -> None:
    stay = await make_booking(
        db_session,
        world.cabin,
        world.guest,
        check_in=date(2027, 3, 10),
        check_out=date(2027, 3, 13),
        status=BookingStatus.CHECKED_IN,
    )
    assert await _free(db_session, world, date(2027, 3, 10), date(2027, 3, 13)) == []

    stay.status = BookingStatus.CHECKED_OUT
    await db_session.flush()
    assert await _free(db_session, world, date(2027, 3, 10), date(2027, 3, 13)) == ["Cabin 1"]

    # A real booking for the same dates: the query and the constraint agree.
    data = _data(world.cabin, world.guest, check_in=date(2027, 3, 10), check_out=date(2027, 3, 13))
    booking = await create_booking(db_session, world.prop, world.owner.id, data, TODAY)
    assert booking.status == BookingStatus.UNCONFIRMED


async def test_archived_too_small_and_other_property_cabins_are_left_out(
    db_session: AsyncSession, world: World
) -> None:
    # world.cabin sleeps 2; world.other_cabin belongs to another property.
    big = await make_cabin(db_session, world.prop, "Big", max_capacity=4)
    archived = await make_cabin(db_session, world.prop, "Archived Big", max_capacity=4)
    archived.archived_at = datetime.now(UTC)
    await db_session.flush()

    assert await _free(db_session, world, date(2027, 3, 10), date(2027, 3, 12), 3) == [big.name]
    assert await _free(db_session, world, date(2027, 3, 10), date(2027, 3, 12), 2) == [
        "Big",
        "Cabin 1",
    ]


async def test_availability_prices_are_the_booking_prices(
    db_session: AsyncSession, world: World
) -> None:
    params = AvailabilityParams(
        check_in=date(2027, 3, 10), check_out=date(2027, 3, 13), num_guests=2, has_breakfast=True
    )
    [(cabin, price)] = await check_availability(db_session, world.prop, params, TODAY)
    booking = await create_booking(
        db_session, world.prop, world.owner.id, _data(world.cabin, world.guest), TODAY
    )

    assert cabin.id == world.cabin.id
    assert price.nights == 3
    assert (price.cabin_price, price.extras_price, price.total_price) == (
        booking.cabin_price,
        booking.extras_price,
        booking.total_price,
    )
    assert price.total_price == Decimal("540.00")


async def test_availability_checks_the_dates_first(db_session: AsyncSession, world: World) -> None:
    # Without validate_stay, Postgres would reject the backwards range: a 500.
    with pytest.raises(CheckoutInvalidError):
        await _free(db_session, world, date(2027, 3, 12), date(2027, 3, 10))


# --- list ---


@dataclass
class ListWorld:
    """Three bookings (TODAY is 03-01, but the list doesn't care about today):
    early:     Cabin 1, Ann,  03-05 -> 03-08, total 300
    middle:    Cabin 1, Ann,  03-10 -> 03-12, total 200
    cancelled: Cabin 2, Bob,  03-12 -> 03-16, total 500
    """

    world: World
    cabin2: Cabin
    guest2: Guest
    names: dict[int, str]  # booking id -> name above


@pytest.fixture
async def lw(db_session: AsyncSession, world: World) -> ListWorld:
    cabin2 = await make_cabin(db_session, world.prop, "Cabin 2")
    guest2 = await make_guest(db_session, world.prop, "Bob Day")
    early = await make_booking(
        db_session,
        world.cabin,
        world.guest,
        check_in=date(2027, 3, 5),
        check_out=date(2027, 3, 8),
        cabin_price=Decimal("300.00"),
    )
    middle = await make_booking(
        db_session,
        world.cabin,
        world.guest,
        check_in=date(2027, 3, 10),
        check_out=date(2027, 3, 12),
        cabin_price=Decimal("200.00"),
    )
    cancelled = await make_booking(
        db_session,
        cabin2,
        guest2,
        check_in=date(2027, 3, 12),
        check_out=date(2027, 3, 16),
        cabin_price=Decimal("500.00"),
        status=BookingStatus.CANCELLED,
    )
    names = {early.id: "early", middle.id: "middle", cancelled.id: "cancelled"}
    return ListWorld(world, cabin2, guest2, names)


async def _listed(db: AsyncSession, lw: ListWorld, **params: Any) -> list[str]:
    rows, total = await list_bookings(
        db, lw.world.prop.id, BookingListParams.model_validate(params)
    )
    assert total == len(rows)
    return [lw.names[b.id] for b in rows]


async def test_default_list_is_newest_check_in_first_with_names(
    db_session: AsyncSession, lw: ListWorld
) -> None:
    assert await _listed(db_session, lw) == ["cancelled", "middle", "early"]

    rows, _ = await list_bookings(db_session, lw.world.prop.id, BookingListParams())
    # Loaded by selectinload: reading them here would raise MissingGreenlet otherwise.
    assert (rows[0].cabin.name, rows[0].guest.full_name) == ("Cabin 2", "Bob Day")


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("total", ["middle", "early", "cancelled"]),
        ("-total", ["cancelled", "early", "middle"]),
        ("check_in", ["early", "middle", "cancelled"]),
    ],
)
async def test_list_sorts(
    db_session: AsyncSession, lw: ListWorld, sort: str, expected: list[str]
) -> None:
    assert await _listed(db_session, lw, sort=sort) == expected


async def test_list_filters_by_status_cabin_and_guest(
    db_session: AsyncSession, lw: ListWorld
) -> None:
    assert await _listed(db_session, lw, status="cancelled") == ["cancelled"]
    assert await _listed(db_session, lw, status="unconfirmed") == ["middle", "early"]
    assert await _listed(db_session, lw, cabin_id=lw.cabin2.id) == ["cancelled"]
    assert await _listed(db_session, lw, guest_id=lw.world.guest.id) == ["middle", "early"]


@pytest.mark.parametrize(
    ("period", "expected"),
    [
        # early began on the 5th: it touches the 7th though it started before.
        ({"date_from": "2027-03-07", "date_to": "2027-03-07"}, ["early"]),
        # Only date_from: early leaves on the 8th, so its last night was the 7th.
        ({"date_from": "2027-03-08"}, ["cancelled", "middle"]),
        # Only date_to: middle arrives on the 10th, cancelled on the 12th.
        ({"date_to": "2027-03-10"}, ["middle", "early"]),
        # One day: middle leaves on the 12th (not there that night), cancelled arrives.
        ({"date_from": "2027-03-12", "date_to": "2027-03-12"}, ["cancelled"]),
        # A gap between stays.
        ({"date_from": "2027-03-08", "date_to": "2027-03-09"}, []),
    ],
    ids=["began-earlier", "only-from", "only-to", "same-day", "gap"],
)
async def test_list_date_filter_matches_stays_touching_the_period(
    db_session: AsyncSession, lw: ListWorld, period: dict[str, str], expected: list[str]
) -> None:
    assert await _listed(db_session, lw, **period) == expected


def test_date_to_before_date_from_is_invalid() -> None:
    with pytest.raises(ValidationError) as exc:
        BookingListParams.model_validate({"date_from": "2027-03-10", "date_to": "2027-03-09"})
    assert exc.value.errors()[0]["loc"] == ("date_to",)


# --- cancel ---


async def test_cancel_frees_the_cabin(db_session: AsyncSession, world: World) -> None:
    booking = await make_booking(
        db_session,
        world.cabin,
        world.guest,
        check_in=date(2027, 3, 10),
        check_out=date(2027, 3, 12),
    )
    assert await _free(db_session, world, date(2027, 3, 10), date(2027, 3, 12)) == []

    cancelled = await cancel_booking(db_session, world.prop.id, booking.id)

    assert cancelled.status == BookingStatus.CANCELLED
    assert await _free(db_session, world, date(2027, 3, 10), date(2027, 3, 12)) == ["Cabin 1"]


async def test_a_past_unconfirmed_booking_can_be_cancelled(
    db_session: AsyncSession, world: World
) -> None:
    # A no-show: the dates are over, but it was never checked in.
    booking = await make_booking(
        db_session, world.cabin, world.guest, check_in=date(2027, 2, 1), check_out=date(2027, 2, 3)
    )

    cancelled = await cancel_booking(db_session, world.prop.id, booking.id)
    assert cancelled.status == BookingStatus.CANCELLED


@pytest.mark.parametrize(
    "status",
    [BookingStatus.CANCELLED, BookingStatus.CHECKED_IN, BookingStatus.CHECKED_OUT],
)
async def test_only_an_unconfirmed_booking_can_be_cancelled(
    db_session: AsyncSession, world: World, status: BookingStatus
) -> None:
    booking = await make_booking(db_session, world.cabin, world.guest, status=status)

    with pytest.raises(InvalidStatusError) as exc:
        await cancel_booking(db_session, world.prop.id, booking.id)
    assert exc.value.status_code == 409
    assert exc.value.message == (
        f"Only unconfirmed bookings can be cancelled; this one is {status.value}"
    )


async def test_cancel_of_another_propertys_booking_is_404(
    db_session: AsyncSession, world: World
) -> None:
    other: Booking = await make_booking(db_session, world.other_cabin, world.other_guest)

    with pytest.raises(BookingNotFoundError):
        await cancel_booking(db_session, world.prop.id, other.id)
    assert other.status == BookingStatus.UNCONFIRMED
