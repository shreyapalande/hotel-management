"""price_stay, without the database: the Cabin and Property objects are never
added to a session."""

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.models import Cabin, Property
from app.services.pricing import price_stay

CHECK_IN = date(2027, 3, 10)


def _cabin(regular_price: str, discount: str) -> Cabin:
    return Cabin(
        name="Cabin 1",
        max_capacity=4,
        regular_price=Decimal(regular_price),
        discount=Decimal(discount),
    )


def _prop(breakfast_price: str) -> Property:
    return Property(name="Lakeside Lodge", breakfast_price=Decimal(breakfast_price))


@pytest.mark.parametrize(
    (
        "regular_price",
        "discount",
        "nights",
        "num_guests",
        "has_breakfast",
        "expected_cabin",
        "expected_extras",
        "expected_total",
    ),
    [
        # (200 - 50) x 3 = 450; breakfast 15 x 3 nights x 2 guests = 90.
        ("200.00", "50.00", 3, 2, True, "450.00", "90.00", "540.00"),
        ("200.00", "50.00", 3, 2, False, "450.00", "0.00", "450.00"),
        ("99.99", "0.00", 7, 1, False, "699.93", "0.00", "699.93"),
    ],
    ids=["with-breakfast", "without-breakfast", "cents-times-seven"],
)
def test_price_stay(
    regular_price: str,
    discount: str,
    nights: int,
    num_guests: int,
    has_breakfast: bool,
    expected_cabin: str,
    expected_extras: str,
    expected_total: str,
) -> None:
    price = price_stay(
        _cabin(regular_price, discount),
        _prop("15.00"),
        CHECK_IN,
        CHECK_IN + timedelta(days=nights),
        num_guests,
        has_breakfast,
    )

    assert price.nights == nights
    assert price.cabin_price == Decimal(expected_cabin)
    assert price.extras_price == Decimal(expected_extras)
    assert price.total_price == Decimal(expected_total)


def test_no_breakfast_extras_keep_two_decimal_places() -> None:
    # Decimal("0") == Decimal("0.00"), so the value test above can't tell
    # them apart; the string can. It is what the API sends.
    price = price_stay(
        _cabin("200.00", "50.00"),
        _prop("15.00"),
        CHECK_IN,
        CHECK_IN + timedelta(days=3),
        2,
        has_breakfast=False,
    )
    assert str(price.extras_price) == "0.00"
