"""The rules of check-in, check-out and the Today lists, on the service.

The services take `now` or `today` as arguments, so fixed dates are safe here.
The races are in test_booking_concurrency.py.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import AppError
from app.models import Booking, BookingStatus, Cabin, Guest, Property, User
from app.schemas.bookings import BookingCreate
from app.schemas.cabins import CabinUpdate
from app.services.bookings import (
    CabinOccupiedError,
    InvalidStatusError,
    StayEndedError,
    TooEarlyError,
    TotalChangedError,
    cancel_booking,
    check_in,
    check_out,
    create_booking,
    list_available_cabins,
    list_today,
    quote_check_in,
)
from app.services.cabins import update_cabin
from tests.factories import make_booking, make_cabin, make_guest, make_property, make_user

UNCONFIRMED = BookingStatus.UNCONFIRMED
CHECKED_IN = BookingStatus.CHECKED_IN
CHECKED_OUT = BookingStatus.CHECKED_OUT
CANCELLED = BookingStatus.CANCELLED


def _march(day: int, hour: int = 15) -> datetime:
    return datetime(2027, 3, day, hour, tzinfo=UTC)


# make_booking's stay is 10 to 12 March, for 200.00.
NOW = _march(10)
PRICE = Decimal("200.00")


@dataclass
class World:
    owner: User
    prop: Property  # UTC, breakfast 15.00
    cabin: Cabin
    ann: Guest
    bob: Guest


async def _make_world(session: AsyncSession) -> World:
    owner = await make_user(session, "o@example.com")
    prop = await make_property(session, owner)
    prop.breakfast_price = Decimal("15.00")
    cabin = await make_cabin(session, prop)
    ann = await make_guest(session, prop, "Ann Lee")
    bob = await make_guest(session, prop, "Bob Ray")
    await session.commit()
    return World(owner, prop, cabin, ann, bob)


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    return await _make_world(db_session)


# --- status ---


async def _check_in(db: AsyncSession, prop: Property, booking_id: int) -> Booking:
    return await check_in(db, prop, booking_id, add_breakfast=False, amount_paid=PRICE, now=NOW)


async def _check_out(db: AsyncSession, prop: Property, booking_id: int) -> Booking:
    return await check_out(db, prop, booking_id, now=NOW)


async def _cancel(db: AsyncSession, prop: Property, booking_id: int) -> Booking:
    return await cancel_booking(db, prop.id, booking_id)


Action = Callable[[AsyncSession, Property, int], Awaitable[Booking]]


@pytest.mark.parametrize(
    ("action", "before", "after"),  # after None: refused
    [
        (_check_in, UNCONFIRMED, CHECKED_IN),
        (_check_in, CHECKED_IN, None),
        (_check_in, CHECKED_OUT, None),
        (_check_in, CANCELLED, None),
        (_check_out, UNCONFIRMED, None),
        (_check_out, CHECKED_IN, CHECKED_OUT),
        (_check_out, CHECKED_OUT, None),
        (_check_out, CANCELLED, None),
        (_cancel, UNCONFIRMED, CANCELLED),
        (_cancel, CHECKED_IN, None),
        (_cancel, CHECKED_OUT, None),
        (_cancel, CANCELLED, None),
    ],
)
async def test_every_action_from_every_status(
    db_session: AsyncSession,
    world: World,
    action: Action,
    before: BookingStatus,
    after: BookingStatus | None,
) -> None:
    booking = await make_booking(db_session, world.cabin, world.ann, status=before)

    if after is None:
        with pytest.raises(InvalidStatusError):
            await action(db_session, world.prop, booking.id)
    else:
        await action(db_session, world.prop, booking.id)

    await db_session.refresh(booking)
    assert booking.status == (after or before)


async def test_check_in_and_check_out_record_payment_and_times(
    db_session: AsyncSession, world: World
) -> None:
    booking = await make_booking(db_session, world.cabin, world.ann)

    await _check_in(db_session, world.prop, booking.id)
    await db_session.refresh(booking)
    assert booking.is_paid
    assert booking.checked_in_at == NOW
    assert booking.checked_out_at is None

    await check_out(db_session, world.prop, booking.id, now=_march(12, 10))
    await db_session.refresh(booking)
    assert booking.checked_in_at == NOW
    assert booking.checked_out_at == _march(12, 10)


# --- days ---


@pytest.mark.parametrize(
    ("timezone", "now", "error"),
    [
        ("UTC", _march(9), TooEarlyError),
        ("UTC", _march(10), None),
        ("UTC", _march(11), None),
        ("UTC", _march(12), StayEndedError),
        # 02:00 UTC is 21:00 the evening before in New York. The UTC date would
        # give the opposite answer both times.
        ("America/New_York", _march(10, 2), TooEarlyError),
        ("America/New_York", _march(12, 2), None),
    ],
    ids=[
        "day-before",
        "first-day",
        "last-night",
        "check-out-day",
        "new-york-still-the-day-before",
        "new-york-still-the-last-night",
    ],
)
async def test_check_in_is_open_from_the_first_day_to_the_last_night(
    db_session: AsyncSession,
    world: World,
    timezone: str,
    now: datetime,
    error: type[AppError] | None,
) -> None:
    world.prop.timezone = timezone
    booking = await make_booking(db_session, world.cabin, world.ann)
    await db_session.commit()

    async def attempt() -> None:
        await check_in(
            db_session, world.prop, booking.id, add_breakfast=False, amount_paid=PRICE, now=now
        )

    if error is None:
        await attempt()
    else:
        with pytest.raises(error):
            await attempt()

    await db_session.refresh(booking)
    assert booking.status == (CHECKED_IN if error is None else UNCONFIRMED)


# --- the cabin ---


async def test_an_occupied_cabin_is_refused_until_the_guest_checks_out(
    committing_sessions: async_sessionmaker[AsyncSession],
) -> None:
    # Real sessions, one per action, as in the app: the refusal comes from the
    # database and breaks off its transaction.
    async with committing_sessions() as session:
        world = await _make_world(session)
        # Ann should have left on the 10th, the day Bob arrives.
        anns = await make_booking(
            session,
            world.cabin,
            world.ann,
            check_in=date(2027, 3, 8),
            check_out=date(2027, 3, 10),
            status=CHECKED_IN,
        )
        bobs = await make_booking(session, world.cabin, world.bob)
        await session.commit()

    async with committing_sessions() as session:
        with pytest.raises(CabinOccupiedError):
            await _check_in(session, world.prop, bobs.id)
    async with committing_sessions() as session:
        refused = await session.get_one(Booking, bobs.id)
    assert refused.status == UNCONFIRMED
    assert not refused.is_paid

    async with committing_sessions() as session:
        await _check_out(session, world.prop, anns.id)
    async with committing_sessions() as session:
        await _check_in(session, world.prop, bobs.id)
    async with committing_sessions() as session:
        saved = await session.get_one(Booking, bobs.id)
    assert saved.status == CHECKED_IN


async def test_after_an_early_departure_the_cabin_can_be_booked_and_checked_into(
    db_session: AsyncSession, world: World
) -> None:
    anns = await make_booking(
        db_session, world.cabin, world.ann, check_out=date(2027, 3, 14), status=CHECKED_IN
    )
    today, until = date(2027, 3, 11), date(2027, 3, 13)

    async def free() -> list[int]:
        cabins = await list_available_cabins(db_session, world.prop.id, today, until, 1)
        return [c.id for c in cabins]

    assert await free() == []
    await check_out(db_session, world.prop, anns.id, now=_march(11, 9))
    assert await free() == [world.cabin.id]

    data = BookingCreate(
        cabin_id=world.cabin.id,
        guest_id=world.bob.id,
        check_in=today,
        check_out=until,
        num_guests=1,
    )
    bobs = await create_booking(db_session, world.prop, world.owner.id, data, today)
    await check_in(
        db_session,
        world.prop,
        bobs.id,
        add_breakfast=False,
        amount_paid=PRICE,  # 100 x 2 nights
        now=_march(11),
    )

    await db_session.refresh(bobs)
    assert bobs.status == CHECKED_IN


# --- money: with breakfast, 200 + 15 x 2 nights x 1 guest = 230 ---


@pytest.mark.parametrize("amount", ["200.00", "229.99", "230.01"])
async def test_a_wrong_amount_changes_nothing(
    committing_sessions: async_sessionmaker[AsyncSession], amount: str
) -> None:
    async with committing_sessions() as session:
        world = await _make_world(session)
        booking = await make_booking(session, world.cabin, world.ann)
        await session.commit()

    async with committing_sessions() as session:
        with pytest.raises(TotalChangedError):
            await check_in(
                session,
                world.prop,
                booking.id,
                add_breakfast=True,
                amount_paid=Decimal(amount),
                now=NOW,
            )

    # A new session, so this is what is really in the database.
    async with committing_sessions() as session:
        saved = await session.get_one(Booking, booking.id)
    assert not saved.has_breakfast
    assert saved.extras_price == Decimal("0.00")
    assert saved.total_price == PRICE
    assert saved.status == UNCONFIRMED
    assert not saved.is_paid
    assert saved.checked_in_at is None


@pytest.mark.parametrize("add_breakfast", [False, True])
async def test_breakfast_already_included_is_not_charged_again(
    db_session: AsyncSession, world: World, add_breakfast: bool
) -> None:
    # Booked when breakfast was cheaper: today's price would give 30.00.
    booking = await make_booking(db_session, world.cabin, world.ann, extras_price=Decimal("20.00"))
    booking.has_breakfast = True
    await db_session.commit()

    await check_in(
        db_session,
        world.prop,
        booking.id,
        add_breakfast=add_breakfast,
        amount_paid=Decimal("220.00"),
        now=NOW,
    )

    await db_session.refresh(booking)
    assert booking.status == CHECKED_IN
    assert booking.has_breakfast
    assert booking.cabin_price == PRICE
    assert booking.extras_price == Decimal("20.00")
    assert booking.total_price == Decimal("220.00")


async def test_a_breakfast_price_changed_after_the_quote_is_refused(
    db_session: AsyncSession, world: World
) -> None:
    booking = await make_booking(db_session, world.cabin, world.ann)

    async def pay(amount: str) -> None:
        await check_in(
            db_session,
            world.prop,
            booking.id,
            add_breakfast=True,
            amount_paid=Decimal(amount),
            now=NOW,
        )

    quote = await quote_check_in(db_session, world.prop, booking.id)
    assert quote.total_with_breakfast == Decimal("230.00")
    world.prop.breakfast_price = Decimal("20.00")
    await db_session.commit()

    with pytest.raises(TotalChangedError):
        await pay("230.00")

    # A fresh quote has the new price, and that amount is accepted.
    quote = await quote_check_in(db_session, world.prop, booking.id)
    assert quote.total_with_breakfast == Decimal("240.00")
    await pay("240.00")
    await db_session.refresh(booking)
    assert booking.total_price == Decimal("240.00")


async def test_a_new_cabin_price_does_not_change_what_the_guest_pays(
    db_session: AsyncSession, world: World
) -> None:
    booking = await make_booking(db_session, world.cabin, world.ann)
    await update_cabin(
        db_session, world.prop.id, world.cabin.id, CabinUpdate(regular_price=Decimal("999.00"))
    )

    await check_in(
        db_session,
        world.prop,
        booking.id,
        add_breakfast=True,
        amount_paid=Decimal("230.00"),
        now=NOW,
    )

    await db_session.refresh(booking)
    assert booking.has_breakfast
    assert booking.cabin_price == PRICE
    assert booking.extras_price == Decimal("30.00")
    assert booking.total_price == Decimal("230.00")


# --- today ---


async def test_today_lists_arrivals_departures_and_guests_staying(
    db_session: AsyncSession, world: World
) -> None:
    rows = [  # today is the 10th; each booking has its own cabin
        ("arrives today", 10, 12, UNCONFIRMED),
        ("late, last night", 8, 11, UNCONFIRMED),
        ("no-show, stay over", 8, 10, UNCONFIRMED),
        ("arrives tomorrow", 11, 13, UNCONFIRMED),
        ("cancelled", 10, 12, CANCELLED),
        ("leaves today", 8, 10, CHECKED_IN),
        ("overdue", 7, 9, CHECKED_IN),
        ("stays", 9, 11, CHECKED_IN),
        ("already left", 8, 10, CHECKED_OUT),
    ]
    for name, start, end, status in rows:
        await make_booking(
            db_session,
            await make_cabin(db_session, world.prop, name),
            world.ann,
            check_in=date(2027, 3, start),
            check_out=date(2027, 3, end),
            status=status,
        )
    # Another property, with a booking that would fit in every group.
    other = await make_property(db_session, world.owner, "Other")
    other_guest = await make_guest(db_session, other)
    for name, start, end, status in rows:
        await make_booking(
            db_session,
            await make_cabin(db_session, other, f"Other: {name}"),
            other_guest,
            check_in=date(2027, 3, start),
            check_out=date(2027, 3, end),
            status=status,
        )

    board = await list_today(db_session, world.prop, date(2027, 3, 10))

    # In order of cabin name.
    assert [b.cabin.name for b in board.arrivals] == ["arrives today", "late, last night"]
    assert [b.cabin.name for b in board.departures] == ["leaves today", "overdue"]
    assert [b.cabin.name for b in board.staying] == ["stays"]
