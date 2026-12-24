"""The database rules on cabins and guests.

Same pattern as test_models_constraints.py: each insert that should fail runs
inside begin_nested() (a SAVEPOINT), so the session stays usable, and each
test checks the constraint name, so the right rule is what fired.
"""

from datetime import UTC, datetime
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Cabin, Property
from tests.factories import make_cabin, make_guest, make_property, make_user


@pytest.fixture
async def prop(db_session: AsyncSession) -> Property:
    owner = await make_user(db_session, "owner@example.com")
    return await make_property(db_session, owner, "Lakeside Lodge")


@pytest.fixture
async def other_prop(db_session: AsyncSession) -> Property:
    owner = await make_user(db_session, "other@example.com")
    return await make_property(db_session, owner, "Other Hotel")


# --- cabins ---


async def test_cabin_for_zero_people_is_rejected(db_session: AsyncSession, prop: Property) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_cabin(db_session, prop, max_capacity=0)
    assert "ck_cabins_max_capacity_positive" in str(exc.value)


async def test_negative_price_is_rejected(db_session: AsyncSession, prop: Property) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_cabin(db_session, prop, regular_price=Decimal("-1.00"))
    # A negative price also breaks discount <= regular_price (0 <= -1 is
    # false), and Postgres reports only one of the failing CHECKs. Which one
    # is not something to rely on, so either name passes.
    error = str(exc.value)
    assert (
        "ck_cabins_regular_price_non_negative" in error
        or "ck_cabins_discount_lte_regular_price" in error
    )


async def test_negative_discount_is_rejected(db_session: AsyncSession, prop: Property) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_cabin(db_session, prop, discount=Decimal("-1.00"))
    assert "ck_cabins_discount_non_negative" in str(exc.value)


async def test_discount_above_price_is_rejected(db_session: AsyncSession, prop: Property) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_cabin(
                db_session, prop, regular_price=Decimal("100.00"), discount=Decimal("100.01")
            )
    assert "ck_cabins_discount_lte_regular_price" in str(exc.value)


async def test_discount_equal_to_price_is_allowed(db_session: AsyncSession, prop: Property) -> None:
    # The boundary: a free cabin is odd but valid.
    cabin = await make_cabin(
        db_session, prop, regular_price=Decimal("100.00"), discount=Decimal("100.00")
    )
    assert cabin.id is not None


async def test_same_name_in_other_case_is_rejected(
    db_session: AsyncSession, prop: Property
) -> None:
    await make_cabin(db_session, prop, "Cabin 1")

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_cabin(db_session, prop, "cabin 1")
    assert "uq_cabins_property_id_lower_name" in str(exc.value)


async def test_same_name_at_another_property_is_allowed(
    db_session: AsyncSession, prop: Property, other_prop: Property
) -> None:
    await make_cabin(db_session, prop, "Cabin 1")
    cabin = await make_cabin(db_session, other_prop, "Cabin 1")
    assert cabin.id is not None


async def test_archived_cabin_keeps_its_name_reserved(
    db_session: AsyncSession, prop: Property
) -> None:
    archived = await make_cabin(db_session, prop, "Cabin 1")
    archived.archived_at = datetime.now(UTC)
    await db_session.flush()

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_cabin(db_session, prop, "Cabin 1")
    assert "uq_cabins_property_id_lower_name" in str(exc.value)


async def test_cabin_server_defaults_are_loaded_after_flush(
    db_session: AsyncSession, prop: Property
) -> None:
    # Not make_cabin: it always sends a discount, so the default never runs.
    cabin = Cabin(property_id=prop.id, name="Defaults", max_capacity=2, regular_price=Decimal(50))
    db_session.add(cabin)
    await db_session.flush()

    assert cabin.discount == Decimal("0.00")
    assert cabin.archived_at is None
    assert cabin.created_at is not None


# --- guests ---


async def test_same_email_twice_in_one_property_is_rejected(
    db_session: AsyncSession, prop: Property
) -> None:
    await make_guest(db_session, prop, "Ann Lee", email="ann@example.com")

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_guest(db_session, prop, "Ann Other", email="ann@example.com")
    assert "uq_guests_property_id_email" in str(exc.value)


async def test_same_email_at_another_property_is_allowed(
    db_session: AsyncSession, prop: Property, other_prop: Property
) -> None:
    await make_guest(db_session, prop, email="ann@example.com")
    guest = await make_guest(db_session, other_prop, email="ann@example.com")
    assert guest.id is not None


async def test_two_guests_without_email_are_allowed(
    db_session: AsyncSession, prop: Property
) -> None:
    # Postgres treats NULLs as distinct under UNIQUE.
    first = await make_guest(db_session, prop, "Walk-in One")
    second = await make_guest(db_session, prop, "Walk-in Two")
    assert first.email is None
    assert second.email is None


async def test_blank_email_is_rejected(db_session: AsyncSession, prop: Property) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_guest(db_session, prop, email="")
    assert "ck_guests_email_not_blank" in str(exc.value)


async def test_email_with_capitals_is_rejected(db_session: AsyncSession, prop: Property) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_guest(db_session, prop, email="Ann@Example.com")
    assert "ck_guests_email_lowercase" in str(exc.value)
