"""The demo hotel as plain data: which cabins, guests and bookings, and what
happens to each booking on which day. No session and no clock: the caller
passes `today`, and saves the plan its own way (scripts/seed.py through the
services). The same `today` always gives the same plan.
"""

import random
from dataclasses import dataclass
from datetime import date, time, timedelta
from decimal import Decimal

from app.models import BookingStatus
from app.schemas.cabins import CabinCreate
from app.schemas.guests import GuestCreate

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


# When things happened on their day, in the hotel's time.
BOOKED_AT = time(12, 30)
CHECKED_IN_AT = time(15, 30)
CHECKED_OUT_AT = time(10, 30)

PAST_DAYS = 90
HORIZON = 60  # days ahead
MAX_GUESTS = 4  # planned bookings fit the settings below
MIN_NIGHTS = 1
MAX_NIGHTS = 30
BREAKFAST_PRICE = Decimal("15.00")
STAYS_PER_CABIN = 4  # upcoming ones
CANCELLED = 4  # of the past stays, and again of the upcoming ones
GAPS = [0, 0, 2, 5, 9, 14]  # days between stays; 0 = back to back


@dataclass(frozen=True)
class PlannedCabin:
    data: CabinCreate
    archived: bool


@dataclass(frozen=True)
class PlannedBooking:
    key: str  # saved as the booking's notes: how a later run finds it
    cabin: str  # a cabin name from MAIN_CABINS
    guest: int  # an index into DemoPlan.main_guests
    check_in: date
    check_out: date
    num_guests: int
    has_breakfast: bool
    booked_on: date
    status: BookingStatus  # what it is in the end
    # The days it really happened. Always before today: today is for the user.
    checked_in_on: date | None = None
    checked_out_on: date | None = None  # before check_out if they left early


@dataclass(frozen=True)
class DemoPlan:
    main_cabins: list[PlannedCabin]
    second_cabins: list[PlannedCabin]
    main_guests: list[GuestCreate]
    second_guests: list[GuestCreate]
    main_bookings: list[PlannedBooking]  # by check-in: save them in this order


def build_plan(today: date) -> DemoPlan:
    """The whole demo, around the hotel's date `today`."""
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
    active = [c.data for c in main_cabins if not c.archived]
    main_bookings = _plan_bookings(rng, today, active, len(main_guests))
    return DemoPlan(main_cabins, second_cabins, main_guests, second_guests, main_bookings)


def _cabin(rng: random.Random, name: str, discounted: bool, archived: bool) -> PlannedCabin:
    price = Decimal(rng.randrange(80, 401, 5))
    share = rng.uniform(0.10, 0.30)  # drawn for every cabin, so the sequence is fixed
    discount = Decimal(round(price * Decimal(str(share)))) if discounted else Decimal(0)
    data = CabinCreate(
        name=name, max_capacity=rng.randint(2, 8), regular_price=price, discount=discount
    )
    return PlannedCabin(data=data, archived=archived)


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


@dataclass
class _Stay:
    """A stay being planned, in days from today."""

    cabin: CabinCreate
    start: int
    nights: int
    status: BookingStatus
    guest: int
    checked_out: int | None = None

    @property
    def end(self) -> int:
        return self.start + self.nights


# Today's lists, by position among the active cabins: (cabin, start, nights, status).
_NOW = [
    # Arrivals: one into a free cabin, one into the overdue guest's, one late.
    (0, 0, 3, BookingStatus.UNCONFIRMED),
    (1, 0, 2, BookingStatus.UNCONFIRMED),
    (2, -1, 3, BookingStatus.UNCONFIRMED),
    # Departures: one overdue since yesterday, one today.
    (1, -4, 3, BookingStatus.CHECKED_IN),
    (3, -3, 3, BookingStatus.CHECKED_IN),
    # Staying.
    (4, -1, 2, BookingStatus.CHECKED_IN),
    (5, -2, 5, BookingStatus.CHECKED_IN),
    (6, -4, 6, BookingStatus.CHECKED_IN),
    (7, -1, 5, BookingStatus.CHECKED_IN),
]


def _plan_bookings(
    rng: random.Random, today: date, cabins: list[CabinCreate], guest_count: int
) -> list[PlannedBooking]:
    """Stays in one cabin never overlap, except a cancelled one that is rebooked."""
    # Different people, so nobody is in two cabins today.
    people = rng.sample(range(guest_count), len(_NOW))
    now = [
        _Stay(cabins[cabin], start, nights, status, guest)
        for (cabin, start, nights, status), guest in zip(_NOW, people, strict=True)
    ]
    past: list[_Stay] = []
    upcoming: list[_Stay] = []
    for i, cabin in enumerate(cabins):
        here = [s for s in now if s.cabin is cabin]
        # Every past guest is gone by yesterday, or by the current guest's arrival.
        last_day = min([-1, *(s.start for s in here)])
        past += _fill(rng, cabin, guest_count, -PAST_DAYS + rng.choice(GAPS), last_day)
        if i == 0:
            # Full for a week from today, with the arrival above: 3 + 2 + 2 nights.
            for start in (3, 5):
                guest = rng.randrange(guest_count)
                upcoming.append(_Stay(cabin, start, 2, BookingStatus.UNCONFIRMED, guest))
            first = 7 + rng.choice(GAPS)
        else:
            # From tomorrow at the earliest: today's arrivals are the ones above.
            first = max([1, *(s.end for s in here)]) + rng.randint(0, 10)
        stays = _fill(rng, cabin, guest_count, first, HORIZON)
        upcoming += stays[: STAYS_PER_CABIN - (2 if i == 0 else 0)]

    # Every past stay happened, except these.
    odd = rng.sample(past, CANCELLED + 1)
    for stay in past:
        stay.status = BookingStatus.CHECKED_OUT
        stay.checked_out = stay.end
    for stay in odd[:CANCELLED]:
        stay.status, stay.checked_out = BookingStatus.CANCELLED, None
    no_show = odd[CANCELLED]
    no_show.status, no_show.checked_out = BookingStatus.UNCONFIRMED, None
    early = rng.choice([s for s in past if s.checked_out is not None and s.nights >= 3])
    early.checked_out = early.start + 1

    # Upcoming ones: never in the full week, so that week stays full.
    cancelled = rng.sample([s for s in upcoming if s.cabin is not cabins[0]], CANCELLED)
    for stay in cancelled:
        stay.status = BookingStatus.CANCELLED

    planned: list[PlannedBooking] = []
    # sorted() keeps the order of equal check-ins, and one cabin's stays only
    # share a check-in when one of them is the rebooked one, added below.
    for stay in sorted([*past, *now, *upcoming], key=lambda s: s.start):
        booking = _booking(rng, today, stay, len(planned) + 1)
        planned.append(booking)
        if stay is cancelled[0]:
            # The same cabin and dates for another guest, right after it was cancelled.
            again = _Stay(
                stay.cabin,
                stay.start,
                stay.nights,
                BookingStatus.UNCONFIRMED,
                (stay.guest + 1) % guest_count,
            )
            planned.append(_booking(rng, today, again, len(planned) + 1, booking.booked_on))
    return planned


def _fill(
    rng: random.Random, cabin: CabinCreate, guest_count: int, first: int, last: int
) -> list[_Stay]:
    """Stays one after another, from day `first` at the earliest, all over by `last`."""
    stays: list[_Stay] = []
    day = first
    while day + (nights := rng.randint(1, 5)) <= last:
        guest = rng.randrange(guest_count)
        stays.append(_Stay(cabin, day, nights, BookingStatus.UNCONFIRMED, guest))
        day += nights + rng.choice(GAPS)
    return stays


def _booking(
    rng: random.Random, today: date, stay: _Stay, number: int, booked_on: date | None = None
) -> PlannedBooking:
    check_in = today + timedelta(days=stay.start)
    # 3 to 30 days ahead, but nobody has booked tomorrow yet.
    lead = timedelta(days=rng.randint(3, 30))
    stayed = stay.status in (BookingStatus.CHECKED_IN, BookingStatus.CHECKED_OUT)
    return PlannedBooking(
        key=f"Demo booking {number:03d}",
        cabin=stay.cabin.name,
        guest=stay.guest,
        check_in=check_in,
        check_out=check_in + timedelta(days=stay.nights),
        num_guests=rng.randint(1, min(MAX_GUESTS, stay.cabin.max_capacity)),
        # None for today's arrivals, so the Check-in page can offer it.
        has_breakfast=rng.random() < 0.4 and stay.start != 0,
        booked_on=booked_on or min(today, check_in - lead),
        status=stay.status,
        checked_in_on=check_in if stayed else None,
        checked_out_on=(
            None if stay.checked_out is None else today + timedelta(days=stay.checked_out)
        ),
    )
