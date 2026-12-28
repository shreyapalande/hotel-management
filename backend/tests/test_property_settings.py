"""PATCH /properties/{property_id}: the merged checks, bad input, and two
Managers saving at once. Who may call it is the permission matrix's job."""

import asyncio
from collections.abc import AsyncIterator
from datetime import time
from typing import Any

import pytest
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.main import create_app
from app.models import Property, User
from app.schemas.properties import PropertySettingsUpdate
from app.services import properties as properties_service
from app.services.properties import InvalidCheckTimesError, update_settings
from tests.factories import auth_headers, make_property, make_user
from tests.locks import wait_for_blocked


@pytest.fixture
async def owner(db_session: AsyncSession) -> User:
    return await make_user(db_session, "owner@example.com")


@pytest.fixture
async def prop(db_session: AsyncSession, owner: User) -> Property:
    # Check-in from 15:00, check-out by 11:00: the database's defaults.
    prop = await make_property(db_session, owner)
    await db_session.commit()  # releases the savepoint; the test still rolls back
    return prop


def _url(prop: Property) -> str:
    return f"/api/v1/properties/{prop.id}"


async def _patch(client: AsyncClient, prop: Property, user: User, body: dict[str, Any]) -> Response:
    return await client.patch(_url(prop), json=body, headers=auth_headers(user))


async def test_new_fields_are_saved(client: AsyncClient, owner: User, prop: Property) -> None:
    changes = {
        "name": "  Hillside Lodge ",
        "timezone": "Europe/Berlin",
        "check_in_time": "16:30",
        "check_out_time": "10:00:00",
    }
    response = await _patch(client, prop, owner, changes)

    assert response.status_code == 200, response.text
    stored = (await client.get(_url(prop), headers=auth_headers(owner))).json()
    assert stored == response.json()
    assert stored["name"] == "Hillside Lodge"  # trimmed
    assert stored["timezone"] == "Europe/Berlin"
    assert stored["check_in_time"] == "16:30:00"
    assert stored["check_out_time"] == "10:00:00"


@pytest.mark.parametrize(
    ("body", "status"),
    [
        ({"check_out_time": "15:01"}, 422),
        ({"check_out_time": "15:00"}, 200),  # equal is allowed
        ({"check_in_time": "10:59"}, 422),
        ({"check_in_time": "11:00"}, 200),
        # Each would be wrong with the other's stored value; together they fit.
        ({"check_in_time": "18:00", "check_out_time": "17:00"}, 200),
    ],
)
async def test_one_time_is_compared_with_the_stored_other(
    client: AsyncClient, owner: User, prop: Property, body: dict[str, str], status: int
) -> None:
    response = await _patch(client, prop, owner, body)

    assert response.status_code == status, response.text
    if status == 422:
        assert response.json()["error"]["code"] == "INVALID_CHECK_TIMES"
        stored = (await client.get(_url(prop), headers=auth_headers(owner))).json()
        assert (stored["check_in_time"], stored["check_out_time"]) == ("15:00:00", "11:00:00")


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("check_in_time", "15:00Z"),
        ("check_in_time", "15:00+02:00"),
        ("check_in_time", 54000),  # Pydantic would read it as 15:00 UTC
        ("check_in_time", "15:00:30"),
        ("check_out_time", "24:00"),
        ("name", "   "),
        ("name", "x" * 201),
        ("timezone", "Mars/Olympus"),
        ("checkin_time", "15:00"),  # misspelled: not ignored
        ("name", None),
        ("timezone", None),
        ("min_nights", None),
        ("max_nights", None),
        ("max_guests_per_booking", None),
        ("breakfast_price", None),
        ("check_in_time", None),
        ("check_out_time", None),
    ],
)
async def test_bad_values_are_422_under_their_field(
    client: AsyncClient, owner: User, prop: Property, field: str, value: object
) -> None:
    response = await _patch(client, prop, owner, {field: value})

    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert list(response.json()["error"]["fields"]) == [field]


# --- two Managers at once ---


@pytest.fixture
async def real_client(
    committing_sessions: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncClient]:
    """The app with its own get_session on real, committing connections: each
    request is the whole route, permission check included. An unexpected error
    comes back as the 500 a user would get, instead of being raised here."""
    app = create_app()
    app.state.sessionmaker = committing_sessions
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        yield client


async def _real_property(
    committing_sessions: async_sessionmaker[AsyncSession],
) -> tuple[User, Property]:
    async with committing_sessions() as session:
        owner = await make_user(session, "owner@example.com")
        prop = await make_property(session, owner)
        await session.commit()
    return owner, prop


async def _save_at_once(
    committing_sessions: async_sessionmaker[AsyncSession],
    client: AsyncClient,
    prop: Property,
    user: User,
    first: dict[str, Any],
    second: dict[str, Any],
) -> tuple[Response, Response]:
    """Both requests are under way, waiting for the row in this order, before
    either can save: a third session holds it."""
    async with committing_sessions() as holder:
        await holder.get_one(Property, prop.id, with_for_update=True)
        one = asyncio.create_task(_patch(client, prop, user, first))
        await wait_for_blocked(committing_sessions, 1)
        two = asyncio.create_task(_patch(client, prop, user, second))
        await wait_for_blocked(committing_sessions, 2)
    # The holder is closed, so its lock is gone: both go on.
    return await one, await two


async def test_two_saves_that_only_clash_together_give_one_422(
    committing_sessions: async_sessionmaker[AsyncSession], real_client: AsyncClient
) -> None:
    owner, prop = await _real_property(committing_sessions)

    # Each fits the stored 15:00 and 11:00. Together: out at 14:00, in at 13:00.
    first, second = await _save_at_once(
        committing_sessions,
        real_client,
        prop,
        owner,
        {"check_out_time": "14:00"},
        {"check_in_time": "13:00"},
    )

    assert first.status_code == 200, first.text
    assert second.status_code == 422, second.text
    assert second.json()["error"]["code"] == "INVALID_CHECK_TIMES"
    async with committing_sessions() as session:
        saved = await session.get_one(Property, prop.id)
    assert (saved.check_in_time, saved.check_out_time) == (time(15), time(14))


async def test_two_saves_of_different_fields_are_both_kept(
    committing_sessions: async_sessionmaker[AsyncSession], real_client: AsyncClient
) -> None:
    owner, prop = await _real_property(committing_sessions)

    first, second = await _save_at_once(
        committing_sessions,
        real_client,
        prop,
        owner,
        {"name": "Hillside Lodge"},
        {"breakfast_price": "12.50"},
    )

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    # The page shows this answer after saving, so it needs the other change too.
    assert second.json()["name"] == "Hillside Lodge"
    assert second.json()["breakfast_price"] == "12.50"
    stored = await real_client.get(_url(prop), headers=auth_headers(owner))
    assert stored.json() == second.json()


async def test_a_property_loaded_before_the_lock_is_read_again(
    committing_sessions: async_sessionmaker[AsyncSession],
) -> None:
    # The route doesn't load it first today. If a dependency ever does, the old
    # values must not be what the checks compare with.
    _, prop = await _real_property(committing_sessions)

    async with committing_sessions() as session:
        loaded = await session.get_one(Property, prop.id)
        async with committing_sessions() as other:
            await update_settings(other, prop.id, PropertySettingsUpdate(check_out_time=time(14)))
        assert loaded.check_out_time == time(11)  # this session hasn't noticed

        with pytest.raises(InvalidCheckTimesError):
            await update_settings(session, prop.id, PropertySettingsUpdate(check_in_time=time(13)))


# --- the catch-all ---


async def test_a_broken_check_gives_a_500_without_database_details(
    committing_sessions: async_sessionmaker[AsyncSession],
    real_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    owner, prop = await _real_property(committing_sessions)

    async def without_checks(
        session: AsyncSession, property_id: int, data: PropertySettingsUpdate
    ) -> Property:
        # As if someone forgot the merged check: the database refuses it.
        stored = await session.get_one(Property, property_id)
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(stored, field, value)
        await session.commit()
        return stored

    monkeypatch.setattr(properties_service, "update_settings", without_checks)

    response = await _patch(real_client, prop, owner, {"check_out_time": "23:00"})

    assert response.status_code == 500
    # The whole body, so nothing about the database can be in it.
    assert response.json() == {
        "error": {"code": "INTERNAL_ERROR", "message": "Something went wrong"}
    }
    async with committing_sessions() as session:
        saved = await session.get_one(Property, prop.id)
    assert saved.check_out_time == time(11)
