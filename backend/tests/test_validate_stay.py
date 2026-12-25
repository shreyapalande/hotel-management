"""validate_stay, without the database: the Property is never added to a session.

The property allows 2 to 7 nights and 4 guests. Except for the past-date
cases, stays start a few days after TODAY, so only the date tests depend on
where today falls.
"""

from datetime import date, timedelta

import pytest

from app.core.errors import AppError
from app.models import Property
from app.services.bookings import validate_stay

TODAY = date(2027, 3, 10)
YESTERDAY = TODAY - timedelta(days=1)
LATER = TODAY + timedelta(days=5)


def _prop(min_nights: int = 2, max_nights: int = 7, max_guests: int = 4) -> Property:
    return Property(
        name="Lakeside Lodge",
        min_nights=min_nights,
        max_nights=max_nights,
        max_guests_per_booking=max_guests,
    )


def _days(n: int) -> timedelta:
    return timedelta(days=n)


@pytest.mark.parametrize(
    ("check_in", "check_out", "num_guests", "code"),
    [
        (LATER, LATER, 2, "CHECKOUT_INVALID"),
        (LATER, LATER - _days(1), 2, "CHECKOUT_INVALID"),
        (YESTERDAY, YESTERDAY + _days(3), 2, "CHECKIN_IN_PAST"),
        (LATER, LATER + _days(1), 2, "NIGHTS_BELOW_MINIMUM"),
        (LATER, LATER + _days(8), 2, "NIGHTS_ABOVE_MAXIMUM"),
        (LATER, LATER + _days(3), 5, "GUESTS_ABOVE_MAXIMUM"),
    ],
    ids=[
        "check-out-on-check-in-day",
        "check-out-before-check-in",
        "check-in-yesterday",
        "min-nights-minus-1",
        "max-nights-plus-1",
        "max-guests-plus-1",
    ],
)
def test_invalid_stay_is_rejected(
    check_in: date, check_out: date, num_guests: int, code: str
) -> None:
    with pytest.raises(AppError) as exc:
        validate_stay(_prop(), check_in, check_out, num_guests, TODAY)
    assert exc.value.code == code
    assert exc.value.status_code == 422


@pytest.mark.parametrize(
    ("check_in", "check_out", "num_guests"),
    [
        (TODAY, TODAY + _days(3), 2),
        (LATER, LATER + _days(2), 2),
        (LATER, LATER + _days(7), 2),
        (LATER, LATER + _days(3), 4),
    ],
    ids=["check-in-today", "min-nights", "max-nights", "max-guests"],
)
def test_stay_on_the_limit_is_allowed(check_in: date, check_out: date, num_guests: int) -> None:
    validate_stay(_prop(), check_in, check_out, num_guests, TODAY)


def test_swapped_dates_give_checkout_invalid_not_nights_below_minimum() -> None:
    # A valid 3-night stay with the dates swapped: -3 nights is also below
    # the minimum, so the order of the checks decides which error the user sees.
    with pytest.raises(AppError) as exc:
        validate_stay(_prop(), LATER + _days(3), LATER, 2, TODAY)
    assert exc.value.code == "CHECKOUT_INVALID"


@pytest.mark.parametrize(
    ("prop", "check_out", "num_guests", "message"),
    [
        (_prop(min_nights=2), LATER + _days(1), 2, "The minimum stay is 2 nights"),
        (_prop(max_nights=7), LATER + _days(8), 2, "The maximum stay is 7 nights"),
        (_prop(min_nights=1, max_nights=1), LATER + _days(2), 1, "The maximum stay is 1 night"),
        (_prop(max_guests=4), LATER + _days(3), 5, "The maximum is 4 guests per booking"),
        (_prop(max_guests=1), LATER + _days(3), 2, "The maximum is 1 guest per booking"),
    ],
    ids=["min-plural", "max-plural", "max-singular", "guests-plural", "guests-singular"],
)
def test_message_names_the_limit(
    prop: Property, check_out: date, num_guests: int, message: str
) -> None:
    # No "1 night" minimum case: with min_nights=1, every stay that passes
    # the check-out check already has at least one night.
    with pytest.raises(AppError) as exc:
        validate_stay(prop, LATER, check_out, num_guests, TODAY)
    assert exc.value.message == message
