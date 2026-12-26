from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo


def today_in(tz_name: str, now: datetime | None = None) -> date:
    """Today's date in an IANA timezone such as "Europe/Berlin".

    A property's "today" is its own: at 20:00 UTC it is already tomorrow in
    Auckland. `now` is for tests; it must be timezone-aware, because
    astimezone() would read a naive one as the server's local time.
    """
    if now is None:
        now = datetime.now(UTC)
    elif now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    return now.astimezone(ZoneInfo(tz_name)).date()
