"""Seed a LOCAL database with demo accounts, two properties, cabins, guests,
and about 40 bookings at the main property over the next 60 days.

Run from backend/:  uv run python -m scripts.seed

Refuses any database that isn't on this machine: the demo password below is
in a public repo, so seeding the live database would let anyone log in.
Safe to run again: rows that already exist are skipped (bookings by the key
in their notes, since their dates count from today). The data is the same on
every run (random.Random(42), name lists below); only the dates move.
"""

import asyncio
import random
from collections import Counter
from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.dates import today_in
from app.core.permissions import Role
from app.db import make_engine, make_sessionmaker
from app.models import Booking, BookingStatus, Cabin, Guest, Membership, Property, User
from app.schemas.bookings import BookingCreate
from app.schemas.cabins import CabinCreate
from app.schemas.guests import GuestCreate
from app.schemas.properties import PropertyCreate
from app.services import auth, bookings, cabins, guests, invitations, properties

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


# --- the data, all generated before any lookup, so it never depends on what exists ---

PASSWORD = "seed-password-1"  # fine only because the guard keeps this local

ACCOUNTS = {
    Role.OWNER: ("seed-owner@example.com", "Olivia Owner"),
    Role.MANAGER: ("seed-manager@example.com", "Marco Manager"),
    Role.FRONT_DESK: ("seed-frontdesk@example.com", "Fatima Frontdesk"),
    Role.VIEWER: ("seed-viewer@example.com", "Victor Viewer"),
}

MAIN_PROPERTY = "Lakeside Lodge"
SECOND_PROPERTY = "Pine Ridge"
MAIN_CABINS = [
    "Birch", "Cedar", "Elm", "Fir", "Hazel", "Juniper",
    "Larch", "Maple", "Oak", "Pine", "Rowan", "Willow",
]  # fmt: skip
SECOND_CABINS = ["Alder", "Aspen", "Spruce"]
FIRST_NAMES = [
    "Ann", "Ben", "Chloe", "Dev", "Elena", "Farid", "Grace", "Hiro",
    "Ines", "Jonas", "Kofi", "Lena", "Mateo", "Noor", "Oscar",
]  # fmt: skip
LAST_NAMES = [
    "Lee", "Stone", "Okafor", "Silva", "Novak", "Haddad", "Kim", "Moreau", "Rossi", "Berg",
]  # fmt: skip
NATIONALITIES = ["British", "German", "Indian", "Japanese", "Brazilian", "Nigerian", "French"]


@dataclass(frozen=True)
class CabinSeed:
    data: CabinCreate
    archived: bool


@dataclass(frozen=True)
class BookingSeed:
    """Dates as offsets from today: fixed dates would soon be in the past."""

    key: str  # saved as the booking's notes: how a later run finds it
    cabin: str  # a cabin name from MAIN_CABINS
    guest: int  # an index into SeedData.main_guests
    start: int  # check-in = today + start days
    nights: int
    num_guests: int
    has_breakfast: bool
    cancelled: bool


@dataclass(frozen=True)
class SeedData:
    main_cabins: list[CabinSeed]
    second_cabins: list[CabinSeed]
    main_guests: list[GuestCreate]
    second_guests: list[GuestCreate]
    main_bookings: list[BookingSeed]


HORIZON = 60  # days ahead
MAX_GUESTS = 4  # the property's default max_guests_per_booking
STAYS_PER_CABIN = 4
CANCELLED = 4
GAPS = [0, 0, 2, 5, 9, 14]  # days between stays; 0 = back to back


def _cabin(rng: random.Random, name: str, discounted: bool, archived: bool) -> CabinSeed:
    price = Decimal(rng.randrange(80, 401, 5))
    share = rng.uniform(0.10, 0.30)  # drawn for every cabin, so the sequence is fixed
    discount = Decimal(round(price * Decimal(str(share)))) if discounted else Decimal(0)
    data = CabinCreate(
        name=name, max_capacity=rng.randint(2, 8), regular_price=price, discount=discount
    )
    return CabinSeed(data=data, archived=archived)


def _guest(rng: random.Random, first: str, last: str, with_email: bool) -> GuestCreate:
    phone = f"+1 555 {rng.randint(1000, 9999)}"
    has_phone = rng.random() < 0.6
    nationality = rng.choice(NATIONALITIES)
    has_nationality = rng.random() < 0.5
    return GuestCreate(
        full_name=f"{first} {last}",
        email=f"{first}.{last}@example.com".lower() if with_email else None,
        phone=phone if has_phone else None,
        nationality=nationality if has_nationality else None,
    )


def generate() -> SeedData:
    rng = random.Random(42)

    # 12 cabins: 4 discounted, 2 archived, one of them also discounted.
    discounted = set(rng.sample(range(len(MAIN_CABINS)), 4))
    plain = [i for i in range(len(MAIN_CABINS)) if i not in discounted]
    archived = {min(discounted), rng.choice(plain)}
    main_cabins = [
        _cabin(rng, name, i in discounted, i in archived) for i, name in enumerate(MAIN_CABINS)
    ]
    second_cabins = [_cabin(rng, name, False, False) for name in SECOND_CABINS]

    # 50 unique names: 45 for the main property, 5 for the second.
    pairs = rng.sample([(f, la) for f in FIRST_NAMES for la in LAST_NAMES], 50)
    # Every 6th guest has no email: 7 of the 45.
    main_guests = [_guest(rng, f, la, i % 6 != 5) for i, (f, la) in enumerate(pairs[:45])]
    second_guests = [_guest(rng, f, la, True) for f, la in pairs[45:]]
    # The same email at both properties is allowed; show it in the data.
    shared = main_guests[0]
    second_guests[0] = second_guests[0].model_copy(update={"email": shared.email})

    # Drawn last, so the cabins and guests above stay what they always were.
    main_bookings = _plan_bookings(rng, main_cabins, len(main_guests))
    return SeedData(main_cabins, second_cabins, main_guests, second_guests, main_bookings)


def _plan_bookings(
    rng: random.Random, cabin_seeds: list[CabinSeed], guest_count: int
) -> list[BookingSeed]:
    """About 40 stays on the active cabins over the next HORIZON days. Stays
    in one cabin never overlap; the first cabin is full for the first week.
    List order is creation order."""
    active = [c.data for c in cabin_seeds if not c.archived]
    # (cabin, start, nights, capacity)
    stays: list[tuple[str, int, int, int]] = []
    for i, cabin in enumerate(active):
        if i == 0:
            # Full for a week, from today: three back-to-back stays, 3 + 2 + 2.
            week = [(0, 3), (3, 2), (5, 2)]
            stays += [(cabin.name, start, n, cabin.max_capacity) for start, n in week]
            day, count = 7 + rng.choice(GAPS), len(week)
        else:
            day, count = rng.randint(0, 15), 0
        while count < STAYS_PER_CABIN + (1 if i == 0 else 0):
            nights = rng.randint(1, 5)
            if day + nights > HORIZON:
                break
            stays.append((cabin.name, day, nights, cabin.max_capacity))
            count += 1
            day += nights + rng.choice(GAPS)

    # Cancelled ones: never in the full week, so that week stays full.
    week_cabin = active[0].name
    cancelled = set(rng.sample([i for i, s in enumerate(stays) if s[0] != week_cabin], CANCELLED))
    rebooked = min(cancelled)

    plans: list[tuple[str, int, int, int, int, bool, bool]] = []
    for i, (cabin_name, start, nights, capacity) in enumerate(stays):
        guest = rng.randrange(guest_count)
        num_guests = rng.randint(1, min(MAX_GUESTS, capacity))
        has_breakfast = rng.random() < 0.4
        plans.append((cabin_name, guest, start, nights, num_guests, has_breakfast, i in cancelled))
        if i == rebooked:
            # The same cabin and dates for another guest, right after it: the
            # cancelled booking is created and cancelled before this one.
            other_guest = (guest + 1) % guest_count
            plans.append((cabin_name, other_guest, start, nights, 1, False, False))

    return [BookingSeed(f"Demo booking {n:02d}", *plan) for n, plan in enumerate(plans, start=1)]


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
    return await properties.create_property(session, owner, PropertyCreate(name=name))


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
    session: AsyncSession, prop: Property, seeds: list[CabinSeed], counts: Counter[str]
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


async def _bookings(
    session: AsyncSession,
    prop: Property,
    booker_id: int,
    cabin_ids: dict[str, int],
    guest_ids: list[int],
    seeds: list[BookingSeed],
    counts: Counter[str],
) -> None:
    """Through create_booking and cancel_booking, so every rule applies.
    Takes plain ids: the rollback after a clash expires every loaded object."""
    today = today_in(prop.timezone)
    for seed in seeds:
        # By key, not by dates: a run on another day plans other dates.
        booking = await session.scalar(
            select(Booking).where(Booking.property_id == prop.id, Booking.notes == seed.key)
        )
        if booking is None:
            check_in = today + timedelta(days=seed.start)
            data = BookingCreate(
                cabin_id=cabin_ids[seed.cabin],
                guest_id=guest_ids[seed.guest],
                check_in=check_in,
                check_out=check_in + timedelta(days=seed.nights),
                num_guests=seed.num_guests,
                has_breakfast=seed.has_breakfast,
                notes=seed.key,
            )
            try:
                booking = await bookings.create_booking(session, prop, booker_id, data, today)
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
        # Even for an existing booking: an earlier run may have stopped between
        # creating and cancelling it.
        if seed.cancelled and booking.status == BookingStatus.UNCONFIRMED:
            await bookings.cancel_booking(session, prop.id, booking.id)
            counts["bookings cancelled"] += 1


async def seed(session: AsyncSession) -> Counter[str]:
    data = generate()
    counts: Counter[str] = Counter()

    users = {
        role: await _user(session, email, name, counts) for role, (email, name) in ACCOUNTS.items()
    }
    owner = users[Role.OWNER]
    main = await _property(session, owner, MAIN_PROPERTY, counts)
    second = await _property(session, owner, SECOND_PROPERTY, counts)
    for role in (Role.MANAGER, Role.FRONT_DESK, Role.VIEWER):
        await _member(session, main, owner, users[role], role, counts)

    main_cabin_ids = await _cabins(session, main, data.main_cabins, counts)
    await _cabins(session, second, data.second_cabins, counts)
    main_guest_ids = await _guests(session, main, data.main_guests, counts)
    await _guests(session, second, data.second_guests, counts)
    # Last: its rollback after a clash expires the objects loaded above.
    # Booked by the Front desk account, as at a real hotel.
    booker_id = users[Role.FRONT_DESK].id
    await _bookings(
        session, main, booker_id, main_cabin_ids, main_guest_ids, data.main_bookings, counts
    )
    return counts


async def main() -> None:
    settings = get_settings()
    # Before the engine exists, so nothing can connect to a remote database.
    require_local_database(str(settings.database_url))

    engine = make_engine(str(settings.database_url))
    try:
        async with make_sessionmaker(engine)() as session:
            counts = await seed(session)
    finally:
        await engine.dispose()

    for key in sorted(counts):
        print(f"{key}: {counts[key]}")
    print(f"\nLog in as any of: {', '.join(email for email, _ in ACCOUNTS.values())}")
    print(f"Password: {PASSWORD}")


if __name__ == "__main__":
    asyncio.run(main())
