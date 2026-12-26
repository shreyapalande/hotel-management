"""The cabins service, called directly. test_cabins_api.py checks the routes."""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import BookingStatus, Cabin, Property
from app.schemas.cabins import CabinCreate, CabinListParams, CabinUpdate
from app.services.cabins import (
    CabinHasBookingsError,
    CabinNameTakenError,
    CabinNotFoundError,
    DiscountExceedsPriceError,
    archive_cabin,
    create_cabin,
    list_cabins,
    restore_cabin,
    update_cabin,
)
from tests.factories import make_booking, make_cabin, make_guest, make_property, make_user

# archive_cabin takes "today" as an argument, so a fixed date is safe here.
TODAY = date(2027, 3, 1)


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
    names, _ = await _names_and_total(db, world, **params)
    return names


async def _names_and_total(
    db: AsyncSession, world: World, **params: object
) -> tuple[list[str], int]:
    rows, total = await list_cabins(db, world.prop.id, CabinListParams.model_validate(params))
    return [c.name for c in rows], total


# --- list ---


async def test_default_list_shows_active_cabins_of_this_property(
    db_session: AsyncSession, world: World
) -> None:
    rows, total = await list_cabins(db_session, world.prop.id, CabinListParams())
    assert [c.name for c in rows] == ["A", "B"]  # not archived C, not the other hotel's X
    assert total == 2


async def test_status_filter(db_session: AsyncSession, world: World) -> None:
    # total counts what the filter keeps, not every cabin of the property.
    assert await _names_and_total(db_session, world, status="archived") == (["C"], 1)
    assert await _names_and_total(db_session, world, status="all") == (["A", "B", "C"], 3)


async def test_discount_filter(db_session: AsyncSession, world: World) -> None:
    assert await _names_and_total(db_session, world, has_discount=True) == (["A"], 1)
    assert await _names_and_total(db_session, world, has_discount=False) == (["B"], 1)


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("name", ["A", "B", "D"]),
        ("-name", ["D", "B", "A"]),
        ("price", ["B", "D", "A"]),  # the guest pays 100, 120, 150
        ("-price", ["A", "D", "B"]),
        ("capacity", ["D", "A", "B"]),  # 2, 4, 6
        ("-capacity", ["B", "A", "D"]),
    ],
)
async def test_every_sort_key_in_both_directions(
    db_session: AsyncSession, world: World, sort: str, expected: list[str]
) -> None:
    # Each key gives a different order, so a sort on the wrong column fails.
    world.discounted.max_capacity = 4
    world.plain.max_capacity = 6
    await make_cabin(db_session, world.prop, "D", max_capacity=2, regular_price=Decimal(120))

    assert await _names(db_session, world, sort=sort) == expected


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


async def test_update_checks_discount_against_the_stored_price(
    db_session: AsyncSession, world: World
) -> None:
    # Only the discount is sent; the stored price of 200 makes it invalid.
    with pytest.raises(DiscountExceedsPriceError):
        await update_cabin(
            db_session, world.prop.id, world.discounted.id, CabinUpdate(discount=Decimal(250))
        )


async def test_update_checks_price_and_discount_sent_together(
    db_session: AsyncSession, world: World
) -> None:
    # The price alone would fail against the stored 50 discount; the discount
    # of 10 is fine on its own. Together they are valid, so the check must use
    # the sent discount, not the stored one.
    cabin = await update_cabin(
        db_session,
        world.prop.id,
        world.discounted.id,
        CabinUpdate(regular_price=Decimal(40), discount=Decimal(10)),
    )
    assert cabin.regular_price == Decimal("40.00")
    assert cabin.discount == Decimal("10.00")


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
    await archive_cabin(db_session, world.prop.id, world.plain.id, TODAY)
    first = world.plain.archived_at
    assert first is not None

    await archive_cabin(db_session, world.prop.id, world.plain.id, TODAY)
    assert world.plain.archived_at == first


async def test_restore_clears_archived_at(db_session: AsyncSession, world: World) -> None:
    cabin = await restore_cabin(db_session, world.prop.id, world.archived.id)
    assert cabin.archived_at is None
    assert await _names(db_session, world) == ["A", "B", "C"]


async def test_archive_and_restore_of_another_propertys_cabin_are_not_found(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(CabinNotFoundError):
        await archive_cabin(db_session, world.prop.id, world.other_cabin.id, TODAY)
    with pytest.raises(CabinNotFoundError):
        await restore_cabin(db_session, world.prop.id, world.other_cabin.id)


# --- archive guard ---
# TODAY is 2027-03-01: "yesterday" is 02-28.


@pytest.mark.parametrize(
    ("status", "check_in", "check_out"),
    [
        (BookingStatus.UNCONFIRMED, date(2027, 3, 10), date(2027, 3, 12)),  # upcoming
        (BookingStatus.UNCONFIRMED, date(2027, 2, 27), date(2027, 3, 2)),  # stay runs over today
        (BookingStatus.CHECKED_IN, date(2027, 2, 27), date(2027, 3, 2)),
        # Should have left yesterday but is still checked in: the guest is there.
        (BookingStatus.CHECKED_IN, date(2027, 2, 25), date(2027, 2, 28)),
    ],
    ids=["upcoming", "unconfirmed-today", "checked-in", "checked-in-overdue"],
)
async def test_archive_is_refused_while_the_cabin_has_open_bookings(
    db_session: AsyncSession,
    world: World,
    status: BookingStatus,
    check_in: date,
    check_out: date,
) -> None:
    guest = await make_guest(db_session, world.prop)
    await make_booking(
        db_session, world.plain, guest, check_in=check_in, check_out=check_out, status=status
    )

    with pytest.raises(CabinHasBookingsError) as exc:
        await archive_cabin(db_session, world.prop.id, world.plain.id, TODAY)
    assert exc.value.status_code == 409
    assert world.plain.archived_at is None


@pytest.mark.parametrize(
    ("status", "check_in", "check_out"),
    [
        (BookingStatus.UNCONFIRMED, date(2027, 2, 26), date(2027, 3, 1)),  # leaves today
        (BookingStatus.CANCELLED, date(2027, 3, 10), date(2027, 3, 12)),
        (BookingStatus.CHECKED_OUT, date(2027, 2, 27), date(2027, 3, 2)),
    ],
    ids=["unconfirmed-leaves-today", "cancelled", "checked-out"],
)
async def test_archive_is_allowed_when_no_booking_is_open(
    db_session: AsyncSession,
    world: World,
    status: BookingStatus,
    check_in: date,
    check_out: date,
) -> None:
    guest = await make_guest(db_session, world.prop)
    await make_booking(
        db_session, world.plain, guest, check_in=check_in, check_out=check_out, status=status
    )

    await archive_cabin(db_session, world.prop.id, world.plain.id, TODAY)
    assert world.plain.archived_at is not None


async def test_archiving_an_archived_cabin_still_changes_nothing(
    db_session: AsyncSession, world: World
) -> None:
    # A booking on an already archived cabin (possible only for rows made
    # before the guard): archiving again is still a quiet no-op, not a 409.
    first = world.archived.archived_at
    guest = await make_guest(db_session, world.prop)
    await make_booking(db_session, world.archived, guest)

    await archive_cabin(db_session, world.prop.id, world.archived.id, TODAY)
    assert world.archived.archived_at == first


async def test_pages_do_not_overlap_when_prices_are_equal(db_session: AsyncSession) -> None:
    owner = await make_user(db_session, "pages@example.com")
    prop = await make_property(db_session, owner)
    # All at make_cabin's default price, so every row ties on the sort key.
    ids: set[int] = set()
    for i in range(5):
        ids.add((await make_cabin(db_session, prop, f"Cabin {i}")).id)

    seen: list[int] = []
    for page in range(1, 4):
        rows, total = await list_cabins(
            db_session, prop.id, CabinListParams(sort="price", page=page, page_size=2)
        )
        seen.extend(c.id for c in rows)
        assert total == 5  # every match, whatever the page
    assert len(seen) == 5  # no cabin on two pages
    assert set(seen) == ids  # no cabin on none
