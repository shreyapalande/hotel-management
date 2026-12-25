from datetime import date

from app.core.errors import AppError
from app.models import Property


class CheckoutInvalidError(AppError):
    status_code = 422
    code = "CHECKOUT_INVALID"
    message = "Check-out must be after check-in"


class CheckinInPastError(AppError):
    status_code = 422
    code = "CHECKIN_IN_PAST"
    message = "Check-in can't be in the past"


class NightsBelowMinimumError(AppError):
    status_code = 422
    code = "NIGHTS_BELOW_MINIMUM"
    message = "The stay is shorter than the property's minimum nights"


class NightsAboveMaximumError(AppError):
    status_code = 422
    code = "NIGHTS_ABOVE_MAXIMUM"
    message = "The stay is longer than the property's maximum nights"


class GuestsAboveMaximumError(AppError):
    status_code = 422
    code = "GUESTS_ABOVE_MAXIMUM"
    message = "The number of guests exceeds the property's maximum per booking"


def _plural(count: int, word: str) -> str:
    """_plural(1, "night") -> "1 night", _plural(2, "night") -> "2 nights"."""
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def validate_stay(
    prop: Property, check_in: date, check_out: date, num_guests: int, today: date
) -> None:
    if check_out <= check_in:
        raise CheckoutInvalidError()

    if check_in < today:
        raise CheckinInPastError()

    nights = (check_out - check_in).days
    if nights < prop.min_nights:
        raise NightsBelowMinimumError(f"The minimum stay is {_plural(prop.min_nights, 'night')}")
    if nights > prop.max_nights:
        raise NightsAboveMaximumError(f"The maximum stay is {_plural(prop.max_nights, 'night')}")
    if num_guests > prop.max_guests_per_booking:
        raise GuestsAboveMaximumError(
            f"The maximum is {_plural(prop.max_guests_per_booking, 'guest')} per booking"
        )
