from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.models import Cabin, Property


@dataclass(frozen=True)
class StayPrice:
    nights: int
    cabin_price: Decimal
    extras_price: Decimal
    total_price: Decimal


def price_stay(
    cabin: Cabin,
    prop: Property,
    check_in: date,
    check_out: date,
    num_guests: int,
    has_breakfast: bool,
) -> StayPrice:
    """Call validate_stay first: this trusts the dates and the guest count."""
    nights = (check_out - check_in).days
    cabin_price = (cabin.regular_price - cabin.discount) * nights
    extras_price = prop.breakfast_price * nights * num_guests if has_breakfast else Decimal("0.00")
    total_price = cabin_price + extras_price
    return StayPrice(nights, cabin_price, extras_price, total_price)
