"""The demo hotel on the live site: one-click login, and a hotel that rebuilds
itself. Strangers use it, so nothing here may reach another hotel's rows."""

import asyncio
import logging
import secrets
from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

from sqlalchemy import delete, exists, func, insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.dates import today_in
from app.core.errors import AppError
from app.core.permissions import Role
from app.core.security import hash_password
from app.models import Booking, Cabin, Guest, Invitation, Membership, Property, User
from app.services import auth
from app.services.bookings import arriving_on
from app.services.demo_plan import (
    BOOKED_AT,
    BREAKFAST_PRICE,
    CHECKED_IN_AT,
    CHECKED_OUT_AT,
    MAX_GUESTS,
    MAX_NIGHTS,
    MIN_NIGHTS,
    PlannedBooking,
    build_plan,
)
from app.services.pricing import price_stay

logger = logging.getLogger(__name__)

# .invalid can never be a real domain, and EmailStr refuses it: nobody can
# register one of these addresses, or invite one to a real hotel.
DEMO_USERS = {
    Role.OWNER: ("owner@demo.invalid", "Demo Owner"),
    Role.MANAGER: ("manager@demo.invalid", "Demo Manager"),
    Role.FRONT_DESK: ("frontdesk@demo.invalid", "Demo Front Desk"),
    Role.VIEWER: ("viewer@demo.invalid", "Demo Viewer"),
}

# Everything a demo Owner can change under Settings.
HOTEL = {
    "name": "Lakeside Lodge (demo)",
    "timezone": "UTC",
    "min_nights": MIN_NIGHTS,
    "max_nights": MAX_NIGHTS,
    "max_guests_per_booking": MAX_GUESTS,
    "breakfast_price": BREAKFAST_PRICE,
    "check_in_time": time(15),
    "check_out_time": time(11),
}

REBUILD_LOCK = 20261229  # any number, as long as no other advisory lock uses it


class DemoNotAvailableError(AppError):
    status_code = 404
    code = "DEMO_NOT_AVAILABLE"
    message = "The demo isn't available"


class NotADemoHotelError(Exception):
    """demo_built_on is set on a hotel whose Owner isn't a demo user. Not an
    AppError: this must never happen, so it is a 500 with a traceback in the log."""


async def log_in(session: AsyncSession, role: Role) -> auth.IssuedTokens:
    if not get_settings().demo_enabled:
        raise DemoNotAvailableError

    hotel = await _find_hotel(session)
    if hotel is None or await _is_used_up(session, hotel):
        try:
            await rebuild(session)
        except DBAPIError as error:
            # Most likely another visitor added a cabin or a guest meanwhile. All
            # or nothing: the old data is still there, so this visitor uses that.
            await session.rollback()
            if await _find_hotel(session) is None:
                raise
            # Not str(error): it contains the row, which a visitor typed.
            cause = getattr(error.orig, "__cause__", None)
            logger.error(
                "Demo rebuild failed, kept the old data: %s %s",
                type(cause).__name__,
                getattr(cause, "constraint_name", None),
            )
    user_id = await _restore_team(session, role)
    return await auth.issue_tokens(session, user_id)


async def rebuild(session: AsyncSession) -> None:
    """Empty the demo hotel and fill it again, in one transaction. Does nothing
    if another visitor just did it. The services aren't used: each of them commits."""
    # 1. One rebuild at a time. The first one has no hotel row to lock yet.
    # xact: ends with the transaction, also behind a connection pooler.
    await session.execute(select(func.pg_advisory_xact_lock(REBUILD_LOCK)))

    # 2. The hotel row, against someone saving Settings. Not a plain FOR UPDATE:
    # a new booking holds its cabin and then needs this row, so that could deadlock.
    hotel = await _find_hotel(session, lock=True)
    if hotel is not None and not await _is_used_up(session, hotel):
        await session.commit()  # the visitor we waited for has rebuilt it
        return

    # 3. Only rows of this one hotel, by its id.
    if hotel is not None:
        await _require_demo_owner(session, hotel.id)
        # Bookings being made finish first; later ones find no cabin (404).
        await session.execute(
            select(Cabin.id)
            .where(Cabin.property_id == hotel.id)
            .order_by(Cabin.id)
            .with_for_update()
        )
        # Bookings first: they point at cabins and guests.
        for model in (Booking, Cabin, Guest, Invitation, Membership):
            await session.execute(delete(model).where(model.property_id == hotel.id))

    # 4. The hotel row stays, so links to it keep working.
    now = datetime.now(UTC)
    today = today_in("UTC", now)
    if hotel is None:
        hotel = Property()
        session.add(hotel)
    for field, value in HOTEL.items():
        setattr(hotel, field, value)
    hotel.demo_built_on = today
    await session.flush()  # hotel.id exists now

    # 5. Everything new, one bulk INSERT per table: the database is far away.
    # Without render_nulls, SQLAlchemy leaves out every None, and so splits rows
    # with different empty fields into separate INSERTs.
    bulk = {"render_nulls": True}
    users = await _get_or_add_users(session)
    await session.execute(
        insert(Membership),
        [
            {"user_id": user_id, "property_id": hotel.id, "role": role}
            for role, user_id in users.items()
        ],
    )
    plan = build_plan(today)
    cabins = {
        cabin.name: cabin
        for cabin in await session.scalars(
            insert(Cabin).returning(Cabin),
            [
                {
                    **c.data.model_dump(),
                    "property_id": hotel.id,
                    "archived_at": now if c.archived else None,
                }
                for c in plan.main_cabins
            ],
            execution_options=bulk,
        )
    }
    guest_ids = (
        await session.scalars(
            # In the plan's order: a planned booking names its guest by position.
            insert(Guest).returning(Guest.id, sort_by_parameter_order=True),
            [{**g.model_dump(), "property_id": hotel.id} for g in plan.main_guests],
            execution_options=bulk,
        )
    ).all()
    await session.execute(
        insert(Booking),
        [
            _booking_row(b, hotel, cabins[b.cabin], guest_ids[b.guest], users[Role.FRONT_DESK], now)
            for b in plan.main_bookings
        ],
        execution_options=bulk,
    )
    await session.commit()


def _booking_row(
    plan: PlannedBooking,
    hotel: Property,
    cabin: Cabin,
    guest_id: int,
    booked_by: int,
    now: datetime,
) -> dict[str, object]:
    price = price_stay(
        cabin, hotel, plan.check_in, plan.check_out, plan.num_guests, plan.has_breakfast
    )
    booked_at = _at(plan.booked_on, BOOKED_AT, hotel)
    assert booked_at is not None
    return {
        "property_id": hotel.id,
        "cabin_id": cabin.id,
        "guest_id": guest_id,
        "check_in": plan.check_in,
        "check_out": plan.check_out,
        "num_guests": plan.num_guests,
        "has_breakfast": plan.has_breakfast,
        "status": plan.status,
        "cabin_price": price.cabin_price,
        "extras_price": price.extras_price,
        "total_price": price.total_price,
        "is_paid": plan.checked_in_on is not None,
        "created_by": booked_by,
        "checked_in_at": _at(plan.checked_in_on, CHECKED_IN_AT, hotel),
        "checked_out_at": _at(plan.checked_out_on, CHECKED_OUT_AT, hotel),
        "created_at": min(now, booked_at),  # booked today, but not later than now
    }


def _at(day: date | None, moment: time, hotel: Property) -> datetime | None:
    return None if day is None else datetime.combine(day, moment, ZoneInfo(hotel.timezone))


async def _find_hotel(session: AsyncSession, *, lock: bool = False) -> Property | None:
    """The one hotel that may be rebuilt: uq_properties_one_demo allows no second."""
    stmt = select(Property).where(Property.demo_built_on.is_not(None))
    if lock:
        stmt = stmt.with_for_update(key_share=True)
    # populate_existing: after waiting for a lock, not the values from before it.
    return await session.scalar(stmt.execution_options(populate_existing=True))


async def _is_used_up(session: AsyncSession, hotel: Property) -> bool:
    """Built on an earlier day, or nobody left to check in."""
    # In UTC, whatever the hotel's timezone is now: a visitor can change that.
    if hotel.demo_built_on is None or hotel.demo_built_on < today_in("UTC"):
        return True
    arrivals = exists().where(
        Booking.property_id == hotel.id, arriving_on(today_in(hotel.timezone))
    )
    return not await session.scalar(select(arrivals))


async def _require_demo_owner(session: AsyncSession, property_id: int) -> None:
    """A second safety check, next to demo_built_on. No Owner at all fails too."""
    owner_is_demo = await session.scalar(
        select(User.is_demo)
        .join(Membership, Membership.user_id == User.id)
        .where(Membership.property_id == property_id, Membership.role == Role.OWNER)
    )
    if owner_is_demo is not True:
        raise NotADemoHotelError(f"Property {property_id} isn't owned by a demo user")


async def _demo_user_ids(session: AsyncSession) -> dict[Role, int]:
    # is_demo as well as the email: an address alone never makes a demo user.
    rows = await session.execute(select(User.email, User.id).where(User.is_demo))
    by_email = {email: user_id for email, user_id in rows}
    return {role: by_email[email] for role, (email, _) in DEMO_USERS.items() if email in by_email}


async def _get_or_add_users(session: AsyncSession) -> dict[Role, int]:
    existing = await _demo_user_ids(session)
    if missing := [role for role in DEMO_USERS if role not in existing]:
        # A random password that nobody ever sees. In a thread, as in register.
        hashes = [
            await asyncio.to_thread(hash_password, secrets.token_urlsafe(32)) for _ in missing
        ]
        await session.execute(
            insert(User),
            [
                {
                    "email": DEMO_USERS[role][0],
                    "full_name": DEMO_USERS[role][1],
                    "password_hash": password_hash,
                    "is_demo": True,
                }
                for role, password_hash in zip(missing, hashes, strict=True)
            ],
        )
    return await _demo_user_ids(session) if missing else existing


async def _restore_team(session: AsyncSession, role: Role) -> int:
    """The user to log in, after making sure all four still have their role: a
    demo Owner or Manager can remove the others or change their role."""
    hotel = await _find_hotel(session)
    assert hotel is not None  # rebuilt just now, or it existed before
    await _require_demo_owner(session, hotel.id)
    users = await _demo_user_ids(session)
    rows = await session.execute(
        select(Membership.user_id, Membership.role).where(Membership.property_id == hotel.id)
    )
    roles = {user_id: member_role for user_id, member_role in rows}
    wrong = [r for r, user_id in users.items() if roles.get(user_id) != r]
    if wrong:
        # The same lock as a rebuild, so the two never wait for each other's rows.
        await session.execute(select(func.pg_advisory_xact_lock(REBUILD_LOCK)))
        stmt = pg_insert(Membership).values(
            [{"user_id": users[r], "property_id": hotel.id, "role": r} for r in wrong]
        )
        await session.execute(
            stmt.on_conflict_do_update(
                index_elements=["user_id", "property_id"], set_={"role": stmt.excluded.role}
            )
        )
    return users[role]  # issue_tokens commits
