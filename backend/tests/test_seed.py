"""The seed script against a real database: what it saves, that a second run
changes nothing, and that --reset touches only the seeded hotels."""

from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import Row, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dates import today_in
from app.core.permissions import Role
from app.models import Booking, BookingStatus, Cabin, Guest, Property, User
from app.services import bookings, demo_plan
from scripts.seed import ACCOUNTS, SeedResult, seed
from tests.factories import add_member, make_booking, make_cabin, make_guest, make_property
from tests.factories import make_user as make_account


@pytest.fixture
def short_past(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fewer past stays, for tests that aren't about them."""
    monkeypatch.setattr(demo_plan, "PAST_DAYS", 20)


async def _rows(db: AsyncSession, hotel_id: int) -> list[Row[Any]]:
    """Every column of every booking, straight from the table."""
    table = Booking.__table__
    stmt = select(table).where(table.c.property_id == hotel_id).order_by(table.c.id)
    return list((await db.execute(stmt)).all())


def _today(result: SeedResult) -> tuple[int, int, int]:
    return result.arrivals, result.departures, result.staying


async def _seed_owner(db: AsyncSession) -> User:
    return (await db.scalars(select(User).where(User.email == ACCOUNTS[Role.OWNER][0]))).one()


async def _pay_and_check_in(db: AsyncSession, prop: Property, booking: Booking) -> Booking:
    return await bookings.check_in(
        db,
        prop,
        booking.id,
        add_breakfast=False,
        amount_paid=booking.total_price,
        now=datetime.now(UTC),
    )


async def test_the_whole_plan_is_saved(db_session: AsyncSession) -> None:
    result = await seed(db_session)

    prop = await db_session.get_one(Property, result.hotel_id)
    plan = demo_plan.build_plan(today_in(prop.timezone))
    assert _today(result) == (3, 2, 4)
    assert result.counts["bookings created"] == len(plan.main_bookings)
    assert not [key for key in result.counts if "skipped" in key]
    assert prop.breakfast_price == Decimal("15.00")

    saved = {row.notes: row for row in await _rows(db_session, prop.id)}
    assert len(saved) == len(plan.main_bookings)
    now = datetime.now(UTC)
    for planned in plan.main_bookings:
        row = saved[planned.key]
        assert (row.check_in, row.check_out, row.status) == (
            planned.check_in,
            planned.check_out,
            planned.status,
        ), planned.key
        # In the order it happened: booked, checked in, checked out, now.
        moments = [m for m in (row.created_at, row.checked_in_at, row.checked_out_at, now) if m]
        assert moments == sorted(moments), planned.key
        assert row.created_at.date() == planned.booked_on, planned.key
        for moment, day in (
            (row.checked_in_at, planned.checked_in_on),
            (row.checked_out_at, planned.checked_out_on),
        ):
            assert (moment.date() if moment else None) == day, planned.key
        assert row.is_paid == (planned.checked_in_on is not None), planned.key


@pytest.mark.usefixtures("short_past")
async def test_one_arrival_is_refused_and_one_can_check_in(db_session: AsyncSession) -> None:
    result = await seed(db_session)
    prop = await db_session.get_one(Property, result.hotel_id)
    today = today_in(prop.timezone)
    board = await bookings.list_today(db_session, prop, today)
    occupied = {b.cabin_id for b in [*board.departures, *board.staying]}
    [blocked] = [b for b in board.arrivals if b.cabin_id in occupied]
    free = [b for b in board.arrivals if b.cabin_id not in occupied]

    for booking in free:
        assert (await _pay_and_check_in(db_session, prop, booking)).status == "checked_in"
    with pytest.raises(bookings.CabinOccupiedError):  # last: it breaks the transaction
        await _pay_and_check_in(db_session, prop, blocked)


@pytest.mark.usefixtures("short_past")
async def test_a_second_run_changes_nothing_not_even_the_users_work(
    db_session: AsyncSession,
) -> None:
    result = await seed(db_session)
    prop = await db_session.get_one(Property, result.hotel_id)
    today = today_in(prop.timezone)
    board = await bookings.list_today(db_session, prop, today)
    occupied = {b.cabin_id for b in [*board.departures, *board.staying]}
    arrival = next(b for b in board.arrivals if b.cabin_id not in occupied)
    await _pay_and_check_in(db_session, prop, arrival)
    await bookings.check_out(db_session, prop, board.staying[0].id, now=datetime.now(UTC))
    upcoming = await db_session.scalar(
        select(Booking.id)
        .where(Booking.property_id == prop.id, Booking.check_in > today)
        .where(Booking.status == BookingStatus.UNCONFIRMED)
        .limit(1)
    )
    assert upcoming is not None
    await bookings.cancel_booking(db_session, prop.id, upcoming)
    prop.breakfast_price = Decimal("9.00")
    await db_session.commit()
    before = await _rows(db_session, prop.id)

    again = await seed(db_session)

    assert await _rows(db_session, prop.id) == before
    assert not [key for key in again.counts if "skipped" not in key]
    assert (await db_session.get_one(Property, prop.id)).breakfast_price == Decimal("9.00")


@pytest.mark.usefixtures("short_past")
@pytest.mark.parametrize("stop_in", ["cancel_booking", "check_in", "check_out"])
async def test_an_interrupted_run_is_finished_by_the_next(
    stop_in: str, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = getattr(bookings, stop_in)
    calls = 0

    async def stops_the_second_time(*args: Any, **kwargs: Any) -> Any:
        nonlocal calls
        calls += 1
        if calls == 2:
            raise KeyboardInterrupt
        return await real(*args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(bookings, stop_in, stops_the_second_time)
        with pytest.raises(KeyboardInterrupt):
            await seed(db_session)
    await db_session.rollback()

    result = await seed(db_session)

    assert _today(result) == (3, 2, 4)
    prop = await db_session.get_one(Property, result.hotel_id)
    plan = demo_plan.build_plan(today_in(prop.timezone))
    saved = {row.notes: row.status for row in await _rows(db_session, prop.id)}
    assert saved == {b.key: b.status for b in plan.main_bookings}


@pytest.mark.usefixtures("short_past")
async def test_a_guest_checked_in_by_hand_does_not_stop_the_run(db_session: AsyncSession) -> None:
    """Without --reset, on bookings that aren't the plan's (an older seed)."""
    result = await seed(db_session)
    prop = await db_session.get_one(Property, result.hotel_id)
    board = await bookings.list_today(db_session, prop, today_in(prop.timezone))
    # The guest in the way holds other dates, long before the planned ones.
    staying = board.staying[0]
    guest = await make_guest(db_session, prop, "In The Way")
    staying.status = BookingStatus.UNCONFIRMED
    await db_session.commit()
    by_hand = await make_booking(
        db_session,
        staying.cabin,
        guest,
        check_in=staying.check_in - timedelta(days=400),
        check_out=staying.check_in - timedelta(days=398),
        status=BookingStatus.CHECKED_IN,
    )
    await db_session.commit()

    again = await seed(db_session)

    assert again.counts["check-ins skipped (cabin occupied)"] == 1
    statuses = {row.id: row.status for row in await _rows(db_session, prop.id)}
    assert statuses[by_hand.id] == BookingStatus.CHECKED_IN


@pytest.mark.usefixtures("short_past")
async def test_reset_rebuilds_the_bookings_and_puts_the_limits_back(
    db_session: AsyncSession,
) -> None:
    first = await seed(db_session)
    prop = await db_session.get_one(Property, first.hotel_id)
    cabin = await make_cabin(db_session, prop, "Made by hand")
    guest = await make_guest(db_session, prop, "By Hand")
    await make_booking(db_session, cabin, guest)
    prop.breakfast_price, prop.min_nights, prop.max_nights = Decimal("9.00"), 5, 6
    prop.max_guests_per_booking = 1
    prop.check_in_time = time(16, 0)
    await db_session.commit()
    before = await _rows(db_session, prop.id)

    result = await seed(db_session, reset=True)

    assert result.hotel_id == first.hotel_id
    assert _today(result) == (3, 2, 4)
    assert result.counts[f"bookings DELETED at Lakeside Lodge (id {prop.id})"] == len(before)
    after = await _rows(db_session, prop.id)
    assert len(after) == len(before) - 1  # all but the one made by hand
    assert not {row.id for row in before} & {row.id for row in after}
    await db_session.refresh(prop)
    assert prop.breakfast_price == Decimal("15.00")
    assert (prop.min_nights, prop.max_nights, prop.max_guests_per_booking) == (1, 30, 4)
    # Not the seed's: what the user set stays, and so do cabins and guests.
    assert prop.check_in_time == time(16, 0)
    assert await db_session.get(Cabin, cabin.id) is not None
    assert await db_session.get(Guest, guest.id) is not None


@pytest.mark.usefixtures("short_past")
async def test_reset_leaves_other_hotels_alone_even_with_the_same_name(
    db_session: AsyncSession,
) -> None:
    await seed(db_session)
    stranger = await make_account(db_session, "stranger@example.com")
    other = await make_property(db_session, stranger, "Lakeside Lodge")
    # Worst case: the seed's owner works there too, but doesn't own it.
    await add_member(db_session, other, await _seed_owner(db_session), Role.MANAGER)
    other.breakfast_price = Decimal("7.00")
    cabin = await make_cabin(db_session, other)
    await make_booking(db_session, cabin, await make_guest(db_session, other))
    await db_session.commit()
    before = await _rows(db_session, other.id)
    assert len(before) == 1

    result = await seed(db_session, reset=True)

    assert result.hotel_id != other.id
    assert await _rows(db_session, other.id) == before
    await db_session.refresh(other)
    assert other.breakfast_price == Decimal("7.00")


@pytest.mark.usefixtures("short_past")
@pytest.mark.parametrize("name", ["Lakeside Lodge", "Pine Ridge"])
@pytest.mark.parametrize("reset", [True, False], ids=["reset", "seed"])
async def test_a_renamed_hotel_stops_the_run(
    name: str, reset: bool, db_session: AsyncSession
) -> None:
    first = await seed(db_session)
    owner = await _seed_owner(db_session)
    renamed = (await db_session.scalars(select(Property).where(Property.name == name))).one()
    renamed.name = "My Hotel"
    await db_session.commit()
    before = await _rows(db_session, first.hotel_id)

    with pytest.raises(SystemExit, match="My Hotel") as exc:
        await seed(db_session, reset=reset)

    assert name in str(exc.value)
    assert owner.email in str(exc.value)
    assert await _rows(db_session, first.hotel_id) == before
    assert await db_session.scalar(select(func.count()).select_from(Property)) == 2


@pytest.mark.usefixtures("short_past")
@pytest.mark.parametrize("change", ["archived", "smaller"])
async def test_reset_stops_before_deleting_if_a_cabin_no_longer_fits(
    change: str, db_session: AsyncSession
) -> None:
    first = await seed(db_session)
    cabin = (await db_session.scalars(select(Cabin).where(Cabin.name == "Willow"))).one()
    if change == "archived":
        cabin.archived_at = datetime.now(UTC)
    else:
        cabin.max_capacity = 1
    await db_session.commit()
    before = await _rows(db_session, first.hotel_id)

    with pytest.raises(SystemExit, match="Willow"):
        await seed(db_session, reset=True)

    assert await _rows(db_session, first.hotel_id) == before
