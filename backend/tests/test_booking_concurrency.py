"""Five people book the same cabin for the same dates at the same moment:
exactly one booking, and four clear "just taken" errors.

Needs real commits: in the usual rolled-back test transaction, a second
connection would never see the first one's booking. committing_sessions
empties the tables afterwards.
"""

import asyncio
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import Booking, Property
from app.schemas.bookings import BookingCreate
from app.services.bookings import BookingOverlapError, create_booking
from tests.factories import make_cabin, make_guest, make_property, make_user

# create_booking takes "today" as an argument, so a fixed date is safe here.
TODAY = date(2027, 3, 1)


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
