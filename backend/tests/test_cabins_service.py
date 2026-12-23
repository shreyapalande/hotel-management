"""The cabins service, called directly. test_cabins_api.py checks the routes."""

from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Cabin, Property
from app.schemas.cabins import CabinCreate, CabinListParams, CabinUpdate
from app.services.cabins import (
    CabinNameTakenError,
    CabinNotFoundError,
    DiscountExceedsPriceError,
    archive_cabin,
    create_cabin,
    list_cabins,
    restore_cabin,
    update_cabin,
)
from tests.factories import make_cabin, make_property, make_user


@dataclass
class World:
    prop: Property
    discounted: Cabin  # "A": 200 - 50 discount, the guest pays 150
    plain: Cabin  # "B": 100, no discount
    archived: Cabin  # "C"
    other_cabin: Cabin  # belongs to another property


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    prop = await make_property(db_session, await make_user(db_session, "o@example.com"))
    other = await make_property(db_session, await make_user(db_session, "x@example.com"), "Other")
    discounted = await make_cabin(
        db_session, prop, "A", regular_price=Decimal("200.00"), discount=Decimal("50.00")
    )
    plain = await make_cabin(db_session, prop, "B", regular_price=Decimal("100.00"))
    archived = await make_cabin(db_session, prop, "C")
    archived.archived_at = datetime.now(UTC)
    other_cabin = await make_cabin(db_session, other, "X")
    await db_session.flush()
    return World(prop, discounted, plain, archived, other_cabin)


async def _names(db: AsyncSession, world: World, **params: object) -> list[str]:
    rows, _ = await list_cabins(db, world.prop.id, CabinListParams.model_validate(params))
    return [c.name for c in rows]


# --- list ---


async def test_default_list_shows_active_cabins_of_this_property(
    db_session: AsyncSession, world: World
) -> None:
    rows, total = await list_cabins(db_session, world.prop.id, CabinListParams())
    assert [c.name for c in rows] == ["A", "B"]  # not archived C, not the other hotel's X
    assert total == 2


async def test_status_filter(db_session: AsyncSession, world: World) -> None:
    assert await _names(db_session, world, status="archived") == ["C"]
    assert await _names(db_session, world, status="all") == ["A", "B", "C"]


async def test_discount_filter(db_session: AsyncSession, world: World) -> None:
    assert await _names(db_session, world, has_discount=True) == ["A"]
    assert await _names(db_session, world, has_discount=False) == ["B"]


async def test_price_sort_uses_what_the_guest_pays(db_session: AsyncSession, world: World) -> None:
    # By regular price A (200) would come first; by what the guest pays, A is 150.
    world.plain.regular_price = Decimal("160.00")
    await db_session.flush()
    assert await _names(db_session, world, sort="price") == ["A", "B"]
    assert await _names(db_session, world, sort="-price") == ["B", "A"]


# --- create ---


async def test_create_rejects_discount_above_price(db_session: AsyncSession, world: World) -> None:
    data = CabinCreate(
        name="New", max_capacity=2, regular_price=Decimal("100"), discount=Decimal("101")
    )
    with pytest.raises(DiscountExceedsPriceError):
        await create_cabin(db_session, world.prop.id, data)


async def test_create_rejects_a_taken_name_in_any_case(
    db_session: AsyncSession, world: World
) -> None:
    data = CabinCreate(name="a", max_capacity=2, regular_price=Decimal("100"))
    with pytest.raises(CabinNameTakenError):
        await create_cabin(db_session, world.prop.id, data)
    await db_session.rollback()  # the failed commit leaves the session needing one


# --- update ---


async def test_update_checks_discount_against_the_merged_price(
    db_session: AsyncSession, world: World
) -> None:
    # Only the price is sent; the stored 50 discount makes it invalid.
    with pytest.raises(DiscountExceedsPriceError):
        await update_cabin(
            db_session, world.prop.id, world.discounted.id, CabinUpdate(regular_price=Decimal(40))
        )


async def test_update_changes_only_the_sent_fields(db_session: AsyncSession, world: World) -> None:
    cabin = await update_cabin(
        db_session, world.prop.id, world.plain.id, CabinUpdate(discount=Decimal("10.00"))
    )
    assert cabin.discount == Decimal("10.00")
    assert cabin.regular_price == Decimal("100.00")
    assert cabin.name == "B"


async def test_update_of_another_propertys_cabin_is_not_found(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(CabinNotFoundError):
        await update_cabin(db_session, world.prop.id, world.other_cabin.id, CabinUpdate(name="Z"))
    name = await db_session.scalar(select(Cabin.name).where(Cabin.id == world.other_cabin.id))
    assert name == "X"


async def test_rename_to_an_archived_cabins_name_is_taken(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(CabinNameTakenError):
        await update_cabin(db_session, world.prop.id, world.plain.id, CabinUpdate(name="c"))
    await db_session.rollback()


# --- archive and restore ---


async def test_archiving_twice_keeps_the_first_timestamp(
    db_session: AsyncSession, world: World
) -> None:
    await archive_cabin(db_session, world.prop.id, world.plain.id)
    first = world.plain.archived_at
    assert first is not None

    await archive_cabin(db_session, world.prop.id, world.plain.id)
    assert world.plain.archived_at == first


async def test_restore_clears_archived_at(db_session: AsyncSession, world: World) -> None:
    cabin = await restore_cabin(db_session, world.prop.id, world.archived.id)
    assert cabin.archived_at is None
    assert await _names(db_session, world) == ["A", "B", "C"]


async def test_archive_and_restore_of_another_propertys_cabin_are_not_found(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(CabinNotFoundError):
        await archive_cabin(db_session, world.prop.id, world.other_cabin.id)
    with pytest.raises(CabinNotFoundError):
        await restore_cabin(db_session, world.prop.id, world.other_cabin.id)
