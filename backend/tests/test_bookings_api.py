"""The booking routes through HTTP. The service tests cover the rules;
these check the wiring: status codes, JSON shape and error bodies. Who may
call the route is the permission matrix's job.

The route uses the real clock, so dates count from today: a fixed date would
start failing once it is in the past.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, tzinfo
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.api import bookings as bookings_api
from app.core import dates
from app.core.dates import today_in
from app.models import BookingStatus, Cabin, Guest, Property, User
from tests.factories import (
    auth_headers,
    make_booking,
    make_cabin,
    make_guest,
    make_property,
    make_user,
)


@dataclass
class World:
    prop: Property
    owner: User
    cabin: Cabin
    guest: Guest

    @property
    def url(self) -> str:
        return f"/api/v1/properties/{self.prop.id}/bookings"

    @property
    def availability_url(self) -> str:
        return f"/api/v1/properties/{self.prop.id}/availability"

    def body(self, start: int = 7, nights: int = 3, **extra: Any) -> dict[str, Any]:
        """A valid body: check-in `start` days from the property's today."""
        check_in = today_in(self.prop.timezone) + timedelta(days=start)
        return {
            "cabin_id": self.cabin.id,
            "guest_id": self.guest.id,
            "check_in": check_in.isoformat(),
            "check_out": (check_in + timedelta(days=nights)).isoformat(),
            "num_guests": 2,
            "has_breakfast": True,
            **extra,
        }


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    owner = await make_user(db_session, "owner@example.com")
    prop = await make_property(db_session, owner)
    prop.breakfast_price = Decimal("15.00")
    cabin = await make_cabin(
        db_session, prop, regular_price=Decimal("200.00"), discount=Decimal("50.00")
    )
    guest = await make_guest(db_session, prop, "Ann Lee")
    await db_session.commit()  # releases the savepoint; the test still rolls back
    return World(prop=prop, owner=owner, cabin=cabin, guest=guest)


def _error(response: Any) -> str:
    code: str = response.json()["error"]["code"]
    return code


async def test_create_returns_201_with_server_prices(client: AsyncClient, world: World) -> None:
    response = await client.post(world.url, json=world.body(), headers=auth_headers(world.owner))

    assert response.status_code == 201, response.text
    body = response.json()
    # (200 - 50) x 3 nights; breakfast 15 x 3 nights x 2 guests.
    assert body["cabin_price"] == "450.00"
    assert body["extras_price"] == "90.00"
    assert body["total_price"] == "540.00"
    assert body["cabin"] == {"id": world.cabin.id, "name": "Cabin 1"}
    assert body["guest"] == {"id": world.guest.id, "name": "Ann Lee"}
    assert body["status"] == "unconfirmed"
    for hidden in ("property_id", "created_by", "stay", "cabin_id", "guest_id"):
        assert hidden not in body


async def test_overlapping_booking_is_409(client: AsyncClient, world: World) -> None:
    h = auth_headers(world.owner)
    first = await client.post(world.url, json=world.body(start=7, nights=3), headers=h)
    assert first.status_code == 201, first.text

    # Starts on the first stay's last night.
    second = await client.post(world.url, json=world.body(start=9, nights=2), headers=h)

    assert second.status_code == 409
    assert _error(second) == "BOOKING_OVERLAP"


async def test_today_comes_from_the_property_timezone(
    client: AsyncClient,
    db_session: AsyncSession,
    world: World,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # A spy, not a clever date: no single pair of timezones gives different
    # dates at every hour of the day, so a date-based test would pass or
    # fail depending on when it runs.
    world.prop.timezone = "Pacific/Auckland"
    await db_session.commit()
    seen: list[str] = []

    def spy(tz_name: str, now: datetime | None = None) -> date:
        seen.append(tz_name)
        return today_in(tz_name, now)

    monkeypatch.setattr(bookings_api, "today_in", spy)

    response = await client.post(world.url, json=world.body(), headers=auth_headers(world.owner))

    assert response.status_code == 201, response.text
    assert seen == ["Pacific/Auckland"]


@pytest.mark.parametrize(
    ("extra", "field"),
    [({"total_price": "1.00"}, "total_price"), ({"num_guests": 0}, "num_guests")],
    ids=["total-price-sent", "zero-guests"],
)
async def test_invalid_body_is_422(
    client: AsyncClient, world: World, extra: dict[str, Any], field: str
) -> None:
    response = await client.post(
        world.url, json=world.body(**extra), headers=auth_headers(world.owner)
    )

    assert response.status_code == 422
    assert _error(response) == "VALIDATION_ERROR"
    assert field in response.json()["error"]["fields"]


# --- availability ---


async def test_availability_quotes_what_the_booking_then_costs(
    client: AsyncClient, world: World
) -> None:
    h = auth_headers(world.owner)
    body = world.body()
    query = {k: body[k] for k in ("check_in", "check_out", "num_guests", "has_breakfast")}

    quote = await client.get(world.availability_url, params=query, headers=h)
    assert quote.status_code == 200, quote.text
    [item] = quote.json()
    assert item["cabin"] == {
        "id": world.cabin.id,
        "name": "Cabin 1",
        "max_capacity": 2,
        "image_url": None,
    }
    assert item["nights"] == 3

    booked = await client.post(world.url, json=body, headers=h)
    assert booked.status_code == 201, booked.text
    for key in ("cabin_price", "extras_price", "total_price"):
        assert item[key] == booked.json()[key]
    assert item["total_price"] == "540.00"


async def test_availability_with_backwards_dates_is_422(client: AsyncClient, world: World) -> None:
    today = today_in(world.prop.timezone)
    response = await client.get(
        world.availability_url,
        params={
            "check_in": (today + timedelta(days=9)).isoformat(),
            "check_out": (today + timedelta(days=7)).isoformat(),
            "num_guests": 1,
        },
        headers=auth_headers(world.owner),
    )

    assert response.status_code == 422
    assert _error(response) == "CHECKOUT_INVALID"


# --- list, detail, cancel ---


async def test_list_and_detail_show_names(client: AsyncClient, world: World) -> None:
    h = auth_headers(world.owner)
    created = (await client.post(world.url, json=world.body(), headers=h)).json()

    page = await client.get(world.url, headers=h)
    detail = await client.get(f"{world.url}/{created['id']}", headers=h)

    assert page.status_code == 200, page.text
    assert page.json()["total"] == 1
    assert page.json()["items"] == [created]
    assert detail.status_code == 200, detail.text
    assert detail.json() == created


async def test_list_with_date_to_before_date_from_is_422(client: AsyncClient, world: World) -> None:
    response = await client.get(
        world.url,
        params={"date_from": "2027-03-10", "date_to": "2027-03-09"},
        headers=auth_headers(world.owner),
    )

    assert response.status_code == 422
    assert _error(response) == "VALIDATION_ERROR"
    assert "date_to" in response.json()["error"]["fields"]


async def test_missing_booking_is_404(client: AsyncClient, world: World) -> None:
    response = await client.get(f"{world.url}/999999", headers=auth_headers(world.owner))

    assert response.status_code == 404
    assert _error(response) == "BOOKING_NOT_FOUND"


async def test_cancel_then_cancel_again(client: AsyncClient, world: World) -> None:
    h = auth_headers(world.owner)
    created = (await client.post(world.url, json=world.body(), headers=h)).json()

    first = await client.post(f"{world.url}/{created['id']}/cancel", headers=h)
    second = await client.post(f"{world.url}/{created['id']}/cancel", headers=h)

    assert first.status_code == 200, first.text
    assert first.json()["status"] == "cancelled"
    assert first.json()["cabin"] == created["cabin"]
    assert second.status_code == 409
    assert _error(second) == "INVALID_STATUS"


# --- check-in, check-out, today ---


@pytest.mark.parametrize(
    ("method", "action", "body"),
    [
        ("GET", "check-in", None),
        ("POST", "check-in", {"add_breakfast": False, "amount_paid": "200.00"}),
        ("POST", "check-out", None),
    ],
    ids=["quote", "check-in", "check-out"],
)
async def test_another_propertys_booking_is_404(
    client: AsyncClient,
    db_session: AsyncSession,
    world: World,
    method: str,
    action: str,
    body: dict[str, Any] | None,
) -> None:
    # The same owner has both properties, so only the property filter can refuse.
    other = await make_property(db_session, world.owner, "Other")
    today = today_in(other.timezone)
    status = BookingStatus.CHECKED_IN if action == "check-out" else BookingStatus.UNCONFIRMED
    booking = await make_booking(
        db_session,
        await make_cabin(db_session, other),
        await make_guest(db_session, other),
        check_in=today,
        check_out=today + timedelta(days=2),
        status=status,
    )
    await db_session.commit()
    h = auth_headers(world.owner)

    response = await client.request(
        method, f"{world.url}/{booking.id}/{action}", json=body, headers=h
    )

    assert response.status_code == 404
    assert _error(response) == "BOOKING_NOT_FOUND"
    await db_session.refresh(booking)
    assert booking.status == status

    # The same request in its own property works, so nothing else was wrong.
    own_url = f"/api/v1/properties/{other.id}/bookings/{booking.id}/{action}"
    allowed = await client.request(method, own_url, json=body, headers=h)
    assert allowed.status_code == 200, allowed.text


async def test_today_in_new_york_when_it_is_already_tomorrow_in_utc(
    client: AsyncClient,
    db_session: AsyncSession,
    world: World,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fixed = datetime(2027, 3, 10, 2, 0, tzinfo=UTC)  # 9 March, 21:00 in New York

    class FixedClock(datetime):
        @classmethod
        def now(cls, tz: tzinfo | None = None) -> datetime:  # type: ignore[override]
            return fixed.astimezone(tz)

    monkeypatch.setattr(dates, "datetime", FixedClock)
    monkeypatch.setattr(bookings_api, "datetime", FixedClock)
    world.prop.timezone = "America/New_York"
    booking = await make_booking(db_session, world.cabin, world.guest)  # from 10 March
    await db_session.commit()
    h = auth_headers(world.owner)

    today = await client.get(f"/api/v1/properties/{world.prop.id}/today", headers=h)
    early = await client.post(
        f"{world.url}/{booking.id}/check-in",
        json={"add_breakfast": False, "amount_paid": "200.00"},
        headers=h,
    )

    assert today.status_code == 200, today.text
    assert today.json()["date"] == "2027-03-09"
    assert today.json()["arrivals"] == []
    assert early.status_code == 409
    assert _error(early) == "TOO_EARLY"


# --- archive guard ---


async def test_archiving_a_booked_cabin_is_409_until_cancelled(
    client: AsyncClient, world: World
) -> None:
    h = auth_headers(world.owner)
    created = (await client.post(world.url, json=world.body(), headers=h)).json()
    cabin_url = f"/api/v1/properties/{world.prop.id}/cabins/{world.cabin.id}"

    refused = await client.delete(cabin_url, headers=h)
    assert refused.status_code == 409
    assert _error(refused) == "CABIN_HAS_BOOKINGS"

    await client.post(f"{world.url}/{created['id']}/cancel", headers=h)
    archived = await client.delete(cabin_url, headers=h)
    assert archived.status_code == 204
