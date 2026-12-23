"""The guests service, called directly. test_guests_api.py checks the routes.

The search-escaping tests (% and _) are written by hand in step 5."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Guest, Property
from app.schemas.guests import GuestCreate, GuestListParams, GuestUpdate
from app.services.guests import (
    GuestEmailTakenError,
    GuestNotFoundError,
    create_guest,
    list_guests,
    update_guest,
)
from tests.factories import make_guest, make_property, make_user


@dataclass
class World:
    prop: Property
    other_prop: Property
    ann: Guest  # ann@example.com
    bob: Guest  # phone +1 555 0100, no email
    other_guest: Guest  # "Ann Other" at other_prop


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    prop = await make_property(db_session, await make_user(db_session, "o@example.com"))
    other = await make_property(db_session, await make_user(db_session, "x@example.com"), "Other")
    ann = await make_guest(db_session, prop, "Ann Lee", email="ann@example.com")
    bob = await make_guest(db_session, prop, "Bob Stone", phone="+1 555 0100")
    other_guest = await make_guest(db_session, other, "Ann Other", email="ann@example.com")
    return World(prop, other, ann, bob, other_guest)


async def _names(db: AsyncSession, world: World, **params: object) -> list[str]:
    rows, _ = await list_guests(db, world.prop.id, GuestListParams.model_validate(params))
    return [g.full_name for g in rows]


# --- search ---


async def test_search_ignores_case_and_stays_in_this_property(
    db_session: AsyncSession, world: World
) -> None:
    # "Ann Other" at the other property matches too, but must not appear.
    assert await _names(db_session, world, q="ANN") == ["Ann Lee"]


async def test_search_finds_by_email_and_by_phone(db_session: AsyncSession, world: World) -> None:
    assert await _names(db_session, world, q="ann@exa") == ["Ann Lee"]
    assert await _names(db_session, world, q="555") == ["Bob Stone"]


async def test_blank_search_means_no_filter(db_session: AsyncSession, world: World) -> None:
    rows, total = await list_guests(db_session, world.prop.id, GuestListParams(q="   "))
    assert [g.full_name for g in rows] == ["Ann Lee", "Bob Stone"]
    assert total == 2


async def test_total_counts_every_match(db_session: AsyncSession, world: World) -> None:
    params = GuestListParams(q="o", page_size=1)  # "Bob Stone" and "ann@example.com"
    rows, total = await list_guests(db_session, world.prop.id, params)
    assert len(rows) == 1
    assert total == 2


# --- sort ---


async def test_sort_by_name(db_session: AsyncSession, world: World) -> None:
    assert await _names(db_session, world, sort="name") == ["Ann Lee", "Bob Stone"]
    assert await _names(db_session, world, sort="-name") == ["Bob Stone", "Ann Lee"]


async def test_sort_by_created_at(db_session: AsyncSession, world: World) -> None:
    # now() is the transaction's start time, so every guest made in this test
    # has the same created_at, and the sort would pass on the id tiebreak
    # alone. Set them apart, in the opposite order to the ids.
    now = datetime.now(UTC)
    world.ann.created_at = now
    world.bob.created_at = now - timedelta(days=1)
    await db_session.flush()

    assert await _names(db_session, world, sort="created_at") == ["Bob Stone", "Ann Lee"]
    assert await _names(db_session, world, sort="-created_at") == ["Ann Lee", "Bob Stone"]


# --- create ---


async def test_create_saves_blanks_as_null_and_email_lowercase(
    db_session: AsyncSession, world: World
) -> None:
    data = GuestCreate(
        full_name=" Cara ", email=" Cara@Example.COM ", phone="", nationality=" ", notes=""
    )
    guest = await create_guest(db_session, world.prop.id, data)

    assert guest.full_name == "Cara"
    assert guest.email == "cara@example.com"
    assert guest.phone is None
    assert guest.nationality is None
    assert guest.notes is None


async def test_two_guests_without_email_are_allowed(db_session: AsyncSession, world: World) -> None:
    first = await create_guest(
        db_session, world.prop.id, GuestCreate(full_name="Walk-in", email="")
    )
    second = await create_guest(db_session, world.prop.id, GuestCreate(full_name="Walk-in 2"))
    assert first.email is None
    assert second.email is None


async def test_same_email_at_another_property_is_allowed(
    db_session: AsyncSession, world: World
) -> None:
    # The world already has ann@example.com at both properties; add one more.
    guest = await create_guest(
        db_session, world.other_prop.id, GuestCreate(full_name="B", email="bob@example.com")
    )
    again = await create_guest(
        db_session, world.prop.id, GuestCreate(full_name="B", email="bob@example.com")
    )
    assert guest.id != again.id


async def test_create_with_a_taken_email_in_any_case_is_taken(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(GuestEmailTakenError):
        await create_guest(
            db_session, world.prop.id, GuestCreate(full_name="Ann 2", email="ANN@example.com")
        )
    await db_session.rollback()  # the failed commit leaves the session needing one


# --- update ---


async def test_update_to_a_taken_email_is_taken(db_session: AsyncSession, world: World) -> None:
    with pytest.raises(GuestEmailTakenError):
        await update_guest(
            db_session, world.prop.id, world.bob.id, GuestUpdate(email="Ann@Example.com")
        )
    await db_session.rollback()


async def test_update_clears_fields_set_to_null_or_blank(
    db_session: AsyncSession, world: World
) -> None:
    guest = await update_guest(
        db_session,
        world.prop.id,
        world.bob.id,
        GuestUpdate.model_validate({"phone": None, "notes": "  "}),
    )
    assert guest.phone is None
    assert guest.notes is None
    assert guest.full_name == "Bob Stone"  # not sent, so unchanged


async def test_update_of_another_propertys_guest_is_not_found(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(GuestNotFoundError):
        await update_guest(
            db_session, world.prop.id, world.other_guest.id, GuestUpdate(full_name="Hacked")
        )
    name = await db_session.scalar(select(Guest.full_name).where(Guest.id == world.other_guest.id))
    assert name == "Ann Other"


async def test_search_treats_percent_and_underscore_as_plain_text(
    db_session: AsyncSession, world: World
) -> None:
    await create_guest(db_session, world.prop.id, GuestCreate(full_name="100% Bob"))
    await create_guest(db_session, world.prop.id, GuestCreate(full_name="axb"))
    assert await _names(db_session, world, q="%") == ["100% Bob"]
    # Unescaped, "_" would match the "x" in "axb".
    assert await _names(db_session, world, q="a_b") == []
