"""today_in, with a fixed moment instead of the clock."""

from datetime import UTC, date, datetime

import pytest

from app.core.dates import today_in

# 20:00 UTC on 10 March 2027: 09:00 on the 11th in Auckland (NZDT, UTC+13),
# 12:00 on the 10th in Los Angeles (PST, UTC-8; US daylight saving starts on
# 14 March 2027).
MOMENT = datetime(2027, 3, 10, 20, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("tz_name", "expected"),
    [
        ("Pacific/Auckland", date(2027, 3, 11)),
        ("America/Los_Angeles", date(2027, 3, 10)),
        ("UTC", date(2027, 3, 10)),
    ],
)
def test_same_moment_is_a_different_date_by_timezone(tz_name: str, expected: date) -> None:
    assert today_in(tz_name, MOMENT) == expected


def test_naive_moment_is_rejected() -> None:
    # astimezone() would read it as the server's local time.
    with pytest.raises(ValueError, match="timezone-aware"):
        today_in("UTC", datetime(2027, 3, 10, 20, 0))
