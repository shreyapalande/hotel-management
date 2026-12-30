"""The database rules on properties, memberships and invitations.

Each insert that should fail runs inside begin_nested() (a SAVEPOINT): the
failed statement rolls back only that savepoint, so the session stays usable.
Each test also checks the constraint name, so the right rule is what fired.
"""

import secrets
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Role
from app.models import Invitation, Membership, Property, User
from tests.factories import make_user


def _invitation(prop: Property, email: str, invited_by: int | None = None) -> Invitation:
    return Invitation(
        property_id=prop.id,
        email=email,
        role=Role.VIEWER,
        token_hash=secrets.token_hex(32),
        invited_by=invited_by,
        expires_at=datetime.now(UTC) + timedelta(days=7),
    )


@pytest.fixture
async def owner(db_session: AsyncSession) -> User:
    return await make_user(db_session, "owner@example.com")


@pytest.fixture
async def prop(db_session: AsyncSession) -> Property:
    prop = Property(name="Lakeside Lodge")
    db_session.add(prop)
    await db_session.flush()
    return prop


# --- memberships ---


async def test_second_owner_is_rejected(
    db_session: AsyncSession, owner: User, prop: Property
) -> None:
    db_session.add(Membership(user_id=owner.id, property_id=prop.id, role=Role.OWNER))
    await db_session.flush()
    other = await make_user(db_session, "other@example.com")

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            db_session.add(Membership(user_id=other.id, property_id=prop.id, role=Role.OWNER))
            await db_session.flush()
    assert "uq_memberships_one_owner" in str(exc.value)


async def test_same_user_twice_in_one_property_is_rejected(
    db_session: AsyncSession, owner: User, prop: Property
) -> None:
    db_session.add(Membership(user_id=owner.id, property_id=prop.id, role=Role.VIEWER))
    await db_session.flush()

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            db_session.add(Membership(user_id=owner.id, property_id=prop.id, role=Role.MANAGER))
            await db_session.flush()
    assert "uq_memberships_user_id_property_id" in str(exc.value)


async def test_role_in_capitals_is_rejected_by_check(
    db_session: AsyncSession, owner: User, prop: Property
) -> None:
    # Raw SQL on purpose: through the ORM, Enum(Role) refuses "OWNER" in
    # Python before any SQL is sent, so the CHECK would never be reached.
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await db_session.execute(
                text(
                    "INSERT INTO memberships (user_id, property_id, role) "
                    "VALUES (:user_id, :property_id, 'OWNER')"
                ),
                {"user_id": owner.id, "property_id": prop.id},
            )
    assert "ck_memberships_role" in str(exc.value)


# --- invitations ---


async def test_invitation_with_owner_role_is_rejected(
    db_session: AsyncSession, prop: Property
) -> None:
    invitation = _invitation(prop, "new@example.com")
    invitation.role = Role.OWNER

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            db_session.add(invitation)
            await db_session.flush()
    assert "ck_invitations_role_not_owner" in str(exc.value)


async def test_invitation_email_with_capitals_is_rejected(
    db_session: AsyncSession, prop: Property
) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            db_session.add(_invitation(prop, "New@Example.com"))
            await db_session.flush()
    assert "ck_invitations_email_lowercase" in str(exc.value)


async def test_second_open_invitation_for_same_email_is_rejected(
    db_session: AsyncSession, prop: Property
) -> None:
    db_session.add(_invitation(prop, "new@example.com"))
    await db_session.flush()

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            db_session.add(_invitation(prop, "new@example.com"))
            await db_session.flush()
    assert "uq_invitations_open_property_id_email" in str(exc.value)


async def test_new_invitation_allowed_after_old_one_is_revoked(
    db_session: AsyncSession, prop: Property
) -> None:
    first = _invitation(prop, "new@example.com")
    db_session.add(first)
    await db_session.flush()
    first.revoked_at = datetime.now(UTC)
    await db_session.flush()

    db_session.add(_invitation(prop, "new@example.com"))
    await db_session.flush()

    count = await db_session.scalar(
        select(func.count()).select_from(Invitation).where(Invitation.property_id == prop.id)
    )
    assert count == 2


# --- properties ---


async def test_max_nights_below_min_nights_is_rejected(db_session: AsyncSession) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            db_session.add(Property(name="Bad", min_nights=5, max_nights=2))
            await db_session.flush()
    assert "ck_properties_max_nights_gte_min_nights" in str(exc.value)


async def test_check_out_time_after_check_in_time_is_rejected(db_session: AsyncSession) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            db_session.add(Property(name="Bad", check_in_time=time(11), check_out_time=time(11, 1)))
            await db_session.flush()
    # With the quotes, so it is the whole name: a doubled prefix
    # (ck_properties_ck_properties_...) would pass without them.
    assert '"ck_properties_check_out_time_lte_check_in_time"' in str(exc.value)


async def test_equal_check_in_and_check_out_times_are_allowed(db_session: AsyncSession) -> None:
    prop = Property(name="Noon", check_in_time=time(12), check_out_time=time(12))
    db_session.add(prop)
    await db_session.flush()
    assert prop.id is not None


async def test_server_defaults_are_loaded_after_flush(db_session: AsyncSession) -> None:
    prop = Property(name="Defaults")
    db_session.add(prop)
    await db_session.flush()

    # No refresh(): if eager_defaults hadn't fetched these with RETURNING,
    # reading them would lazy-load and fail with MissingGreenlet.
    assert prop.min_nights == 1
    assert prop.max_nights == 30
    assert prop.max_guests_per_booking == 4
    assert prop.timezone == "UTC"
    assert prop.breakfast_price == Decimal("0.00")
    assert prop.check_in_time == time(15)
    assert prop.check_out_time == time(11)
    assert prop.created_at is not None


# --- deletes ---


async def test_deleting_property_deletes_its_memberships_and_invitations(
    db_session: AsyncSession, owner: User, prop: Property
) -> None:
    db_session.add(Membership(user_id=owner.id, property_id=prop.id, role=Role.OWNER))
    db_session.add(_invitation(prop, "new@example.com"))
    await db_session.flush()

    await db_session.execute(delete(Property).where(Property.id == prop.id))

    # Counted in SQL: objects still in the session would show stale rows.
    memberships = await db_session.scalar(
        select(func.count()).select_from(Membership).where(Membership.property_id == prop.id)
    )
    invitations = await db_session.scalar(
        select(func.count()).select_from(Invitation).where(Invitation.property_id == prop.id)
    )
    assert memberships == 0
    assert invitations == 0


async def test_deleting_inviter_sets_invited_by_to_null(
    db_session: AsyncSession, owner: User, prop: Property
) -> None:
    invitee = await make_user(db_session, "invitee@example.com")
    membership = Membership(
        user_id=invitee.id, property_id=prop.id, role=Role.VIEWER, invited_by=owner.id
    )
    invitation = _invitation(prop, "next@example.com", invited_by=owner.id)
    db_session.add_all([membership, invitation])
    await db_session.flush()

    await db_session.execute(delete(User).where(User.id == owner.id))

    # Column selects read the database. Loading the objects would return the
    # copies already in the session, with invited_by still set.
    # scalar_one() raises if the row is gone, so None here means "row kept,
    # invited_by NULL", not "row deleted".
    membership_inviter = (
        await db_session.execute(
            select(Membership.invited_by).where(Membership.id == membership.id)
        )
    ).scalar_one()
    invitation_inviter = (
        await db_session.execute(
            select(Invitation.invited_by).where(Invitation.id == invitation.id)
        )
    ).scalar_one()
    assert membership_inviter is None
    assert invitation_inviter is None
