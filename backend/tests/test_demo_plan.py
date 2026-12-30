"""The demo plan, without a database: a bad plan is caught before it gets there."""

from datetime import date, timedelta
from itertools import combinations

import pytest

from app.models import HOLDS_CABIN, BookingStatus
from app.services.demo_plan import HORIZON, PAST_DAYS, DemoPlan, PlannedBooking, build_plan

DAYS = [
    date(2026, 12, 28),
    date(2026, 12, 31),
    date(2027, 1, 1),
    date(2027, 2, 28),
    date(2027, 3, 1),
    date(2028, 2, 28),  # leap year
    date(2028, 2, 29),
    date(2028, 3, 1),
]


@pytest.fixture(params=DAYS, ids=str)
def today(request: pytest.FixtureRequest) -> date:
    day = request.param
    assert isinstance(day, date)
    return day


@pytest.fixture
def plan(today: date) -> DemoPlan:
    return build_plan(today)


def _nights(b: PlannedBooking) -> set[date]:
    """The nights a stay occupies: check-out day not included."""
    return {b.check_in + timedelta(days=n) for n in range((b.check_out - b.check_in).days)}


def test_plan_is_the_same_on_every_run(today: date, plan: DemoPlan) -> None:
    assert build_plan(today) == plan


def test_cabins_and_guests(plan: DemoPlan) -> None:
    assert len(plan.main_cabins) == 12
    assert sum(c.archived for c in plan.main_cabins) == 2
    assert sum(c.data.discount > 0 for c in plan.main_cabins) == 4
    assert len(plan.main_guests) == 45
    assert 0 < sum(g.email is None for g in plan.main_guests) < 10
    emails = [g.email for g in plan.main_guests if g.email is not None]
    assert len(emails) == len(set(emails))  # no clash with the unique constraint


def test_today_is_always_3_arrivals_2_departures_4_staying(today: date, plan: DemoPlan) -> None:
    # The rules of list_today, on the plan.
    arrivals = [
        b
        for b in plan.main_bookings
        if b.status == BookingStatus.UNCONFIRMED and b.check_in <= today < b.check_out
    ]
    in_house = [b for b in plan.main_bookings if b.status == BookingStatus.CHECKED_IN]
    departures = [b for b in in_house if b.check_out <= today]

    assert (len(arrivals), len(departures), len(in_house) - len(departures)) == (3, 2, 4)
    assert sum(b.check_in < today for b in arrivals) == 1  # one late
    assert sum(b.check_out < today for b in departures) == 1  # one overdue
    # One arrival's cabin still has its guest: the overdue one.
    occupied = {b.cabin: b for b in in_house}
    blocked = [occupied[b.cabin] for b in arrivals if b.cabin in occupied]
    assert [b.check_out < today for b in blocked] == [True]
    # Nobody is in two places.
    assert len({b.guest for b in [*arrivals, *in_house]}) == 9


def test_stays_in_one_cabin_never_overlap(plan: DemoPlan) -> None:
    # All but the cancelled: also the past ones, which the constraint would let
    # through once they are checked out.
    active = [b for b in plan.main_bookings if b.status != BookingStatus.CANCELLED]
    for a, b in combinations(active, 2):
        if a.cabin == b.cabin:
            assert not _nights(a) & _nights(b), f"{a.key} and {b.key} overlap"


def test_bookings_obey_the_rules(today: date, plan: DemoPlan) -> None:
    capacity = {c.data.name: c.data.max_capacity for c in plan.main_cabins if not c.archived}
    assert len({b.key for b in plan.main_bookings}) == len(plan.main_bookings)
    for b in plan.main_bookings:
        assert b.cabin in capacity, f"{b.key}: archived or unknown cabin"
        assert today - timedelta(days=PAST_DAYS) <= b.check_in, b.key
        assert b.check_out <= today + timedelta(days=HORIZON), b.key
        assert 1 <= len(_nights(b)) <= 30, b.key
        assert 1 <= b.num_guests <= min(4, capacity[b.cabin]), b.key
        assert 0 <= b.guest < len(plan.main_guests), b.key


def test_nothing_happens_in_the_future(today: date, plan: DemoPlan) -> None:
    for b in plan.main_bookings:
        assert b.booked_on <= min(today, b.check_in), b.key
        stayed = b.status in (BookingStatus.CHECKED_IN, BookingStatus.CHECKED_OUT)
        assert (b.checked_in_on is not None) == stayed, b.key
        assert (b.checked_out_on is not None) == (b.status == BookingStatus.CHECKED_OUT), b.key
        # Before today: today is for the user.
        if b.checked_in_on is not None:
            assert b.check_in <= b.checked_in_on < today, b.key
        if b.checked_out_on is not None:
            assert b.check_in < b.checked_out_on < today, b.key


def test_the_past_has_every_kind_of_stay(today: date, plan: DemoPlan) -> None:
    past = [b for b in plan.main_bookings if b.check_out < today]
    assert len(past) >= 80
    assert sum(b.status == BookingStatus.CANCELLED for b in past) == 4
    assert sum(b.status == BookingStatus.UNCONFIRMED for b in past) == 1  # the no-show
    early = [b for b in past if b.checked_out_on is not None and b.checked_out_on < b.check_out]
    assert len(early) == 1


def test_one_upcoming_cancelled_stay_is_rebooked_after_it(today: date, plan: DemoPlan) -> None:
    upcoming = [b for b in plan.main_bookings if b.check_in > today]
    assert 35 <= len(upcoming) <= 45
    assert sum(b.status == BookingStatus.CANCELLED for b in upcoming) == 4
    pairs = [
        (i, j)
        for i, a in enumerate(upcoming)
        if a.status == BookingStatus.CANCELLED
        for j, b in enumerate(upcoming)
        if b.status in HOLDS_CABIN
        and (b.cabin, b.check_in, b.check_out) == (a.cabin, a.check_in, a.check_out)
    ]
    assert len(pairs) == 1
    i, j = pairs[0]
    assert i < j  # created and cancelled before its replacement is created
    assert upcoming[i].guest != upcoming[j].guest


def test_back_to_back_stays_and_a_full_week(today: date, plan: DemoPlan) -> None:
    active = [b for b in plan.main_bookings if b.status in HOLDS_CABIN]
    assert any(a.cabin == b.cabin and a.check_out == b.check_in for a in active for b in active)
    by_cabin: dict[str, set[date]] = {}
    for b in active:
        by_cabin.setdefault(b.cabin, set()).update(_nights(b))
    # Seven nights in a row, from today, in one cabin.
    week = {today + timedelta(days=n) for n in range(7)}
    assert any(week <= nights for nights in by_cabin.values())
