"""Seed a LOCAL database with demo accounts and two hotels. Lakeside Lodge gets
cabins, guests, 90 days of past stays, a busy today and 60 days of bookings.

Run from backend/:  uv run python -m scripts.seed [--reset]

Refuses any database that isn't on this machine: the demo password below is
in a public repo, so seeding the live database would let anyone log in.
Safe to run again: rows that already exist are skipped (bookings by the key
in their notes), and a run that stopped halfway is finished.

--reset first deletes EVERY booking of the two hotels, also those made by
hand, and puts their limits and breakfast price back. Use it on a new day:
today's arrivals are old tomorrow.

What to create is in app/services/demo_plan.py; this file only saves it.
"""

import argparse
import asyncio
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, select
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.dates import today_in
from app.core.permissions import Role
from app.db import make_engine, make_sessionmaker
from app.models import Booking, BookingStatus, Cabin, Guest, Membership, Property, User
from app.schemas.bookings import BookingCreate
from app.schemas.guests import GuestCreate
from app.schemas.properties import PropertyCreate, PropertySettingsUpdate
from app.services import auth, bookings, cabins, guests, invitations, properties
from app.services.demo_plan import (
    BOOKED_AT,
    BREAKFAST_PRICE,
    CHECKED_IN_AT,
    CHECKED_OUT_AT,
    MAX_GUESTS,
    MAX_NIGHTS,
    MIN_NIGHTS,
    DemoPlan,
    PlannedBooking,
    PlannedCabin,
    build_plan,
)

# --- the guard ---

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def require_local_database(url: str) -> None:
    """Exit unless the database is on this machine. Never prints the URL:
    it contains the password."""
    parsed = make_url(url)
    # The asyncpg dialect takes ?host=... over the host before the path, so
    # ...@localhost/x?host=example.com connects to example.com.
    if "host" in parsed.query:
        raise SystemExit("Refusing to seed: the database URL sets a host in its query string.")
    # An allow-list: a host nobody thought of is refused, not let through.
    # No host at all means asyncpg would read PGHOST or use a socket: refused.
    if parsed.host not in LOCAL_HOSTS:
        raise SystemExit("Refusing to seed: the database host is not local.")


# --- accounts and hotels ---

PASSWORD = "seed-password-1"  # fine only because the guard keeps this local

ACCOUNTS = {
    Role.OWNER: ("seed-owner@example.com", "Olivia Owner"),
    Role.MANAGER: ("seed-manager@example.com", "Marco Manager"),
    Role.FRONT_DESK: ("seed-frontdesk@example.com", "Fatima Frontdesk"),
    Role.VIEWER: ("seed-viewer@example.com", "Victor Viewer"),
}

MAIN_PROPERTY = "Lakeside Lodge"
SECOND_PROPERTY = "Pine Ridge"

# The planned bookings only fit these.
SETTINGS = PropertySettingsUpdate(
    min_nights=MIN_NIGHTS,
    max_nights=MAX_NIGHTS,
    max_guests_per_booking=MAX_GUESTS,
    breakfast_price=BREAKFAST_PRICE,
)


@dataclass
class SeedResult:
    hotel_id: int
    arrivals: int
    departures: int
    staying: int
    counts: Counter[str] = field(default_factory=Counter)


# --- get or create, one row at a time ---


async def _user(session: AsyncSession, email: str, full_name: str, counts: Counter[str]) -> User:
    user = await session.scalar(select(User).where(User.email == auth.normalize_email(email)))
    if user is not None:
        counts["users skipped"] += 1
        return user
    counts["users created"] += 1
    return await auth.register(session, email=email, password=PASSWORD, full_name=full_name)


async def _property(
    session: AsyncSession, owner: User, name: str, counts: Counter[str]
) -> Property:
    for prop, role in await properties.list_properties_for_user(session, owner):
        if prop.name == name and role == Role.OWNER:
            counts["properties skipped"] += 1
            return prop
    counts["properties created"] += 1
    prop = await properties.create_property(session, owner, PropertyCreate(name=name))
    return await properties.update_settings(session, prop.id, SETTINGS)


async def _member(
    session: AsyncSession, prop: Property, owner: User, user: User, role: Role, counts: Counter[str]
) -> None:
    existing = await session.scalar(
        select(Membership.id).where(
            Membership.property_id == prop.id, Membership.user_id == user.id
        )
    )
    if existing is not None:
        counts["members skipped"] += 1
        return
    # The real path: the Owner invites, the user accepts with the token.
    actor = await session.scalar(
        select(Membership).where(Membership.property_id == prop.id, Membership.user_id == owner.id)
    )
    assert actor is not None
    _, token = await invitations.create_invitation(session, actor, user.email, role)
    await invitations.accept_invitation(session, user, token)
    counts["members created"] += 1


async def _cabins(
    session: AsyncSession, prop: Property, seeds: list[PlannedCabin], counts: Counter[str]
) -> dict[str, int]:
    """Returns the cabin ids by name."""
    ids: dict[str, int] = {}
    for seed in seeds:
        cabin = await session.scalar(
            select(Cabin).where(
                Cabin.property_id == prop.id,
                func.lower(Cabin.name) == seed.data.name.lower(),
            )
        )
        if cabin is None:
            cabin = await cabins.create_cabin(session, prop.id, seed.data)
            counts["cabins created"] += 1
        else:
            counts["cabins skipped"] += 1
        # Even for an existing cabin: an earlier run may have stopped between
        # creating and archiving it. Archiving twice changes nothing.
        if seed.archived:
            today = today_in(prop.timezone)
            await cabins.archive_cabin(session, prop.id, cabin.id, today)
        ids[seed.data.name] = cabin.id
    return ids


async def _guests(
    session: AsyncSession, prop: Property, seeds: list[GuestCreate], counts: Counter[str]
) -> list[int]:
    """Returns the guest ids, in the order of `seeds`."""
    ids: list[int] = []
    for seed in seeds:
        # By email when there is one: a renamed guest is still found, so the
        # script doesn't try to create them again (409 GUEST_EMAIL_TAKEN).
        if seed.email is not None:
            match = Guest.email == seed.email
        else:
            match = Guest.full_name == seed.full_name
        existing = await session.scalar(
            select(Guest.id).where(Guest.property_id == prop.id, match).limit(1)
        )
        if existing is not None:
            counts["guests skipped"] += 1
            ids.append(existing)
            continue
        guest = await guests.create_guest(session, prop.id, seed)
        counts["guests created"] += 1
        ids.append(guest.id)
    return ids


def _at(day: date, moment: time, prop: Property) -> datetime:
    return datetime.combine(day, moment, ZoneInfo(prop.timezone))


async def _bookings(
    session: AsyncSession,
    prop: Property,
    booker_id: int,
    cabin_ids: dict[str, int],
    guest_ids: list[int],
    planned: list[PlannedBooking],
    counts: Counter[str],
) -> None:
    """Replays each booking through the real services, with the `today` and
    `now` of the day it happened, so every rule applies to the past too.
    Takes plain ids: the rollback after a clash expires every loaded object."""
    for plan in planned:
        # By key, not by dates: a run on another day plans other dates.
        booking = await session.scalar(
            select(Booking).where(Booking.property_id == prop.id, Booking.notes == plan.key)
        )
        if booking is None:
            data = BookingCreate(
                cabin_id=cabin_ids[plan.cabin],
                guest_id=guest_ids[plan.guest],
                check_in=plan.check_in,
                check_out=plan.check_out,
                num_guests=plan.num_guests,
                has_breakfast=plan.has_breakfast,
                notes=plan.key,
            )
            try:
                booking = await bookings.create_booking(
                    session, prop, booker_id, data, plan.booked_on
                )
            except bookings.BookingOverlapError:
                # A booking someone made by hand already holds these dates.
                # Anything else is a real error and stops the script.
                await session.rollback()
                await session.refresh(prop)  # expired by the rollback
                counts["bookings skipped (dates taken)"] += 1
                continue
            counts["bookings created"] += 1
        else:
            counts["bookings skipped"] += 1
        await _replay(session, prop, booking, plan, counts)


async def _replay(
    session: AsyncSession,
    prop: Property,
    booking: Booking,
    plan: PlannedBooking,
    counts: Counter[str],
) -> None:
    """Moves a booking forward to its planned status. Also for an existing one:
    an earlier run may have stopped halfway. Never back, so what someone did in
    the app stays. Dates come from the booking: it may be from an earlier day."""
    # The database stamps the real time, and no service can change that: a
    # past stay would say it was booked after it ended.
    booked_at = _at(booking.check_in + (plan.booked_on - plan.check_in), BOOKED_AT, prop)
    if booking.created_at > booked_at and plan.booked_on < plan.check_in:
        booking.created_at = booked_at
        await session.commit()

    if plan.status == BookingStatus.CANCELLED and booking.status == BookingStatus.UNCONFIRMED:
        await bookings.cancel_booking(session, prop.id, booking.id)
        counts["bookings cancelled"] += 1
    if plan.checked_in_on is not None and booking.status == BookingStatus.UNCONFIRMED:
        try:
            await bookings.check_in(
                session,
                prop,
                booking.id,
                add_breakfast=False,
                amount_paid=booking.total_price,
                now=_at(booking.check_in, CHECKED_IN_AT, prop),
            )
        except bookings.CabinOccupiedError:
            # Someone was checked in there by hand: they stay, this one waits.
            await session.rollback()
            await session.refresh(prop)  # expired by the rollback
            counts["check-ins skipped (cabin occupied)"] += 1
            return
        counts["guests checked in"] += 1
    if plan.checked_out_on is not None and booking.status == BookingStatus.CHECKED_IN:
        left = booking.check_in + (plan.checked_out_on - plan.check_in)
        await bookings.check_out(session, prop, booking.id, now=_at(left, CHECKED_OUT_AT, prop))
        counts["guests checked out"] += 1


# --- which hotels, and --reset ---


async def _seeded_hotels(session: AsyncSession) -> list[Property]:
    """The seed owner's hotels with the seed's names. Another account's hotel
    with the same name is never one of them. Stops if one seems renamed:
    going on would create a second one next to it."""
    email, _ = ACCOUNTS[Role.OWNER]
    owned = (
        await session.scalars(
            select(Property)
            .join(Membership, Membership.property_id == Property.id)
            .join(User, User.id == Membership.user_id)
            .where(User.email == auth.normalize_email(email), Membership.role == Role.OWNER)
            .order_by(Property.id)
        )
    ).all()
    names = [p.name for p in owned]
    others = [p for p in owned if p.name not in (MAIN_PROPERTY, SECOND_PROPERTY)]
    for name in (MAIN_PROPERTY, SECOND_PROPERTY):
        if names.count(name) > 1:
            raise SystemExit(f"Stopped, nothing changed: {email} owns two hotels called {name!r}.")
        if name not in names and others:
            found = ", ".join(f"{p.name!r} (id {p.id})" for p in others)
            raise SystemExit(
                f"Stopped, nothing changed: {email} has no hotel called {name!r}, but owns"
                f" {found}. If you renamed it, change the name back and run this again."
            )
    return [p for p in owned if p not in others]


async def _check_cabins(session: AsyncSession, hotels: list[Property], plan: DemoPlan) -> None:
    """Before --reset deletes anything: would the planned bookings still fit?"""
    main_id = next((p.id for p in hotels if p.name == MAIN_PROPERTY), None)
    needed = {c.data.name.lower(): c.data for c in plan.main_cabins if not c.archived}
    existing = await session.scalars(
        select(Cabin).where(Cabin.property_id == main_id, func.lower(Cabin.name).in_(needed))
    )
    for cabin in existing:
        capacity = min(MAX_GUESTS, needed[cabin.name.lower()].max_capacity)
        if cabin.archived_at is not None or cabin.max_capacity < capacity:
            raise SystemExit(
                f"Stopped, nothing changed: the cabin {cabin.name!r} must be active and sleep"
                f" at least {capacity}. Change it in the app and run this again."
            )


async def _reset(session: AsyncSession, hotels: list[Property], counts: Counter[str]) -> None:
    for hotel in hotels:
        # Only this hotel's rows, by its id.
        deleted = (
            await session.scalars(
                delete(Booking).where(Booking.property_id == hotel.id).returning(Booking.id)
            )
        ).all()
        counts[f"bookings DELETED at {hotel.name} (id {hotel.id})"] = len(deleted)
        await properties.update_settings(session, hotel.id, SETTINGS)  # commits both


async def seed(session: AsyncSession, *, reset: bool = False) -> SeedResult:
    counts: Counter[str] = Counter()
    hotels = await _seeded_hotels(session)
    main_hotel = next((p for p in hotels if p.name == MAIN_PROPERTY), None)
    plan = build_plan(today_in(main_hotel.timezone if main_hotel else "UTC"))
    if reset:
        await _check_cabins(session, hotels, plan)
        await _reset(session, hotels, counts)

    users = {
        role: await _user(session, email, name, counts) for role, (email, name) in ACCOUNTS.items()
    }
    owner = users[Role.OWNER]
    main = await _property(session, owner, MAIN_PROPERTY, counts)
    second = await _property(session, owner, SECOND_PROPERTY, counts)
    for role in (Role.MANAGER, Role.FRONT_DESK, Role.VIEWER):
        await _member(session, main, owner, users[role], role, counts)

    main_cabin_ids = await _cabins(session, main, plan.main_cabins, counts)
    await _cabins(session, second, plan.second_cabins, counts)
    main_guest_ids = await _guests(session, main, plan.main_guests, counts)
    await _guests(session, second, plan.second_guests, counts)
    # Last: its rollback after a clash expires the objects loaded above.
    # Booked by the Front desk account, as at a real hotel.
    booker_id = users[Role.FRONT_DESK].id
    await _bookings(
        session, main, booker_id, main_cabin_ids, main_guest_ids, plan.main_bookings, counts
    )
    # Asked from the app, not counted from the plan: this is what the page shows.
    board = await bookings.list_today(session, main, today_in(main.timezone))
    return SeedResult(
        main.id, len(board.arrivals), len(board.departures), len(board.staying), counts
    )


async def main(args: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m scripts.seed", description="Local demo data.")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="first delete EVERY booking of the two seeded hotels, also those made by hand",
    )
    options = parser.parse_args(args)

    settings = get_settings()
    # Before the engine exists, so nothing can connect to a remote database.
    require_local_database(str(settings.database_url))

    engine = make_engine(str(settings.database_url))
    try:
        async with make_sessionmaker(engine)() as session:
            result = await seed(session, reset=options.reset)
    finally:
        await engine.dispose()

    for key in sorted(result.counts):
        print(f"{key}: {result.counts[key]}")
    print(f"\n{MAIN_PROPERTY}: hotel id {result.hotel_id}, open /p/{result.hotel_id}")
    print(
        f"Today: {result.arrivals} arrivals, {result.departures} departures,"
        f" {result.staying} staying"
    )
    print(f"\nLog in as any of: {', '.join(email for email, _ in ACCOUNTS.values())}")
    print(f"Password: {PASSWORD}")


if __name__ == "__main__":
    asyncio.run(main())
