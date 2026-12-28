"""Races: several people do the same thing at the same moment.

- Five book the same cabin for the same dates: exactly one booking, and four
  clear "just taken" errors.
- Two check in the same booking: one succeeds, the other is told it's done.
- Two check out the same booking: the same.
- One cancels a booking while another checks it in: one of them succeeds.

Needs real commits: in the usual rolled-back test transaction, a second
connection would never see the first one's changes. committing_sessions
empties the tables afterwards.
"""

import asyncio
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import Booking, BookingStatus, Property
from app.schemas.bookings import BookingCreate
from app.services.bookings import (
    BookingOverlapError,
    InvalidStatusError,
    cancel_booking,
    check_in,
    check_out,
    create_booking,
)
from tests.factories import make_booking, make_cabin, make_guest, make_property, make_user

# The services take "today" and "now" as arguments, so fixed dates are safe here.
TODAY = date(2027, 3, 1)
NOW = datetime(2027, 3, 10, 15, 0, tzinfo=UTC)  # the first day of make_booking's stay


async def test_only_one_of_five_simultaneous_bookings_wins(
    committing_sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with committing_sessions() as session:
        owner = await make_user(session, "race@example.com")
        prop = await make_property(session, owner)
        cabin = await make_cabin(session, prop)
        guest = await make_guest(session, prop)
        await session.commit()
    data = BookingCreate(
        cabin_id=cabin.id,
        guest_id=guest.id,
        check_in=date(2027, 3, 10),
        check_out=date(2027, 3, 13),
        num_guests=1,
    )

    async def attempt() -> Booking:
        # Its own session = its own connection and transaction, like two psql
        # windows. One shared session would run the five one after another on
        # one connection: no race at all.
        async with committing_sessions() as session:
            # Loaded here, as the route does: the setup session is closed.
            own_prop = await session.get_one(Property, prop.id)
            return await create_booking(session, own_prop, owner.id, data, TODAY)

    results = await asyncio.gather(*[attempt() for _ in range(5)], return_exceptions=True)

    winners = [r for r in results if isinstance(r, Booking)]
    taken = [r for r in results if isinstance(r, BookingOverlapError)]
    assert len(winners) == 1, results
    # All four are THE overlap error, not just "failed": a deadlock or a raw
    # IntegrityError would also fail, but the user would see a 500.
    assert len(taken) == 4, results

    async with committing_sessions() as session:
        rows = await session.scalar(
            select(func.count()).select_from(Booking).where(Booking.cabin_id == cabin.id)
        )
    assert rows == 1


async def _three_bookings(
    committing_sessions: async_sessionmaker[AsyncSession],
    status: BookingStatus = BookingStatus.UNCONFIRMED,
) -> tuple[Property, list[Booking]]:
    """To be raced one after another. The first race is a warm-up: one side
    pays for the first run of every query, so the other can be done before it
    starts, and then even code without locks passes."""
    async with committing_sessions() as session:
        owner = await make_user(session, "owner@example.com")
        prop = await make_property(session, owner)
        # The default is 0: breakfast charged twice would not show.
        prop.breakfast_price = Decimal("10.00")
        guest = await make_guest(session, prop)
        # The factory's stay: 10 to 12 March, 1 guest, no breakfast, 200.00.
        bookings = [
            await make_booking(session, await make_cabin(session, prop, name), guest, status=status)
            for name in ("Warm-up", "Second", "Third")
        ]
        await session.commit()
    return prop, bookings


def _one_winner(results: Sequence[Booking | BaseException]) -> Booking:
    """The booking as the winner left it. The loser must get InvalidStatusError,
    not just any error: a deadlock would be a 500 for the user."""
    winners = [r for r in results if isinstance(r, Booking)]
    refused = [r for r in results if isinstance(r, InvalidStatusError)]
    assert len(winners) == 1, results
    assert len(refused) == 1, results
    return winners[0]


async def test_only_one_of_two_simultaneous_check_ins_wins(
    committing_sessions: async_sessionmaker[AsyncSession],
) -> None:
    prop, bookings = await _three_bookings(committing_sessions)
    # By hand, not with the app's formula: 200 + 10 x 2 nights x 1 guest.
    expected_total = Decimal("220.00")
    both_ready = asyncio.Barrier(2)

    async def attempt(booking_id: int) -> Booking:
        async with committing_sessions() as session:
            own_prop = await session.get_one(Property, prop.id)
            await both_ready.wait()  # both are connected: start at the same moment
            return await check_in(
                session,
                own_prop,
                booking_id,
                add_breakfast=True,
                amount_paid=expected_total,
                now=NOW,
            )

    for booking in bookings:
        results = await asyncio.gather(
            attempt(booking.id), attempt(booking.id), return_exceptions=True
        )

        _one_winner(results)
        # A new session, so this is what was really saved.
        async with committing_sessions() as session:
            saved = await session.get_one(Booking, booking.id)
        assert saved.status == BookingStatus.CHECKED_IN
        assert saved.extras_price == Decimal("20.00")
        assert saved.total_price == expected_total


async def test_only_one_of_two_simultaneous_check_outs_wins(
    committing_sessions: async_sessionmaker[AsyncSession],
) -> None:
    # check_out never locks the cabin: the booking's lock is its only protection.
    prop, bookings = await _three_bookings(committing_sessions, BookingStatus.CHECKED_IN)
    both_ready = asyncio.Barrier(2)

    async def attempt(booking_id: int, now: datetime) -> Booking:
        async with committing_sessions() as session:
            own_prop = await session.get_one(Property, prop.id)
            await both_ready.wait()
            return await check_out(session, own_prop, booking_id, now=now)

    for booking in bookings:
        # Different times, so the saved row shows whose check-out it was.
        results = await asyncio.gather(
            attempt(booking.id, NOW),
            attempt(booking.id, NOW + timedelta(minutes=1)),
            return_exceptions=True,
        )

        winner = _one_winner(results)
        async with committing_sessions() as session:
            saved = await session.get_one(Booking, booking.id)
        assert saved.status == BookingStatus.CHECKED_OUT
        assert saved.checked_out_at == winner.checked_out_at


async def _wait_for_blocked(
    committing_sessions: async_sessionmaker[AsyncSession], count: int
) -> None:
    """Return once `count` connections are waiting for a lock."""
    async with asyncio.timeout(10):
        while True:
            # A new session each time: Postgres repeats the same answer within
            # one transaction.
            async with committing_sessions() as session:
                blocked = await session.scalar(
                    text(
                        "SELECT count(*) FROM pg_stat_activity"
                        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
                    )
                )
            if blocked == count:
                return
            await asyncio.sleep(0.01)


async def test_cancel_against_check_in_has_one_winner(
    committing_sessions: async_sessionmaker[AsyncSession],
) -> None:
    prop, bookings = await _three_bookings(committing_sessions)

    async def cancel(booking_id: int) -> Booking:
        async with committing_sessions() as session:
            return await cancel_booking(session, prop.id, booking_id)

    async def arrive(booking_id: int) -> Booking:
        async with committing_sessions() as session:
            own_prop = await session.get_one(Property, prop.id)
            return await check_in(
                session,
                own_prop,
                booking_id,
                add_breakfast=False,
                amount_paid=Decimal("200.00"),
                now=NOW,
            )

    # Not a Barrier: check_in runs more queries first, so cancel would always
    # win, and a missing lock in cancel_booking would never show. Here a third
    # session holds the booking until both are waiting for it, in a known order.
    for booking, first, second, expected in (
        (bookings[0], cancel, arrive, BookingStatus.CANCELLED),  # the warm-up
        (bookings[1], cancel, arrive, BookingStatus.CANCELLED),
        (bookings[2], arrive, cancel, BookingStatus.CHECKED_IN),
    ):
        async with committing_sessions() as holder:
            await holder.get_one(Booking, booking.id, with_for_update=True)
            one = asyncio.create_task(first(booking.id))
            await _wait_for_blocked(committing_sessions, 1)
            two = asyncio.create_task(second(booking.id))
            await _wait_for_blocked(committing_sessions, 2)
        # The holder is closed, so its lock is gone: both go on.
        results = await asyncio.gather(one, two, return_exceptions=True)

        winner = _one_winner(results)
        assert winner.status == expected  # first in the queue, so both orders are tested
        async with committing_sessions() as session:
            saved = await session.get_one(Booking, booking.id)
        assert saved.status == winner.status
