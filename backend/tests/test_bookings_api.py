"""The create-booking route through HTTP. The service tests cover the rules;
these check the wiring: status codes, JSON shape and error bodies. Who may
call the route is the permission matrix's job.

The route uses the real clock, so dates count from today: a fixed date would
start failing once it is in the past.
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.api import bookings as bookings_api
from app.core.dates import today_in
from app.models import Cabin, Guest, Property, User
from tests.factories import auth_headers, make_cabin, make_guest, make_property, make_user


@dataclass
class World:
    prop: Property
    owner: User
    cabin: Cabin
    guest: Guest

    @property
    def url(self) -> str:
        return f"/api/v1/properties/{self.prop.id}/bookings"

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
