"""require_permission, called directly (no HTTP): the dependency it returns is
a plain async function. Routes and the JSON error body are covered by the
property routes (step 4) and the permission matrix (step 6).
"""

from dataclasses import dataclass

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import PermissionDeniedError, require_permission
from app.core.permissions import Permission, Role
from app.models import Property, User
from app.services.properties import PropertyNotFoundError
from tests.factories import add_member, make_property, make_user


@dataclass
class World:
    prop: Property
    owner: User
    viewer: User
    # Owns a different property: has memberships, just not in `prop`.
    outsider: User


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    owner = await make_user(db_session, "owner@example.com")
    viewer = await make_user(db_session, "viewer@example.com")
    outsider = await make_user(db_session, "outsider@example.com")

    prop = await make_property(db_session, owner, "Lakeside Lodge")
    await add_member(db_session, prop, viewer, Role.VIEWER)
    await make_property(db_session, outsider, "Other Hotel")
    return World(prop=prop, owner=owner, viewer=viewer, outsider=outsider)


async def test_owner_with_permission_gets_membership(
    db_session: AsyncSession, world: World
) -> None:
    check = require_permission(Permission.MEMBER_INVITE)

    membership = await check(property_id=world.prop.id, user=world.owner, session=db_session)

    assert membership.user_id == world.owner.id
    assert membership.property_id == world.prop.id
    assert membership.role == Role.OWNER


async def test_viewer_without_permission_gets_403(db_session: AsyncSession, world: World) -> None:
    check = require_permission(Permission.MEMBER_INVITE)

    with pytest.raises(PermissionDeniedError) as exc:
        await check(property_id=world.prop.id, user=world.viewer, session=db_session)

    assert exc.value.status_code == 403
    assert exc.value.code == "PERMISSION_DENIED"
    assert "member.invite" in exc.value.message


async def test_viewer_with_permission_gets_membership(
    db_session: AsyncSession, world: World
) -> None:
    check = require_permission(Permission.PROPERTY_READ)

    membership = await check(property_id=world.prop.id, user=world.viewer, session=db_session)

    assert membership.user_id == world.viewer.id
    assert membership.property_id == world.prop.id
    assert membership.role == Role.VIEWER


async def test_member_of_another_property_gets_404(db_session: AsyncSession, world: World) -> None:
    # The outsider owns a property, so a query that forgot to filter by
    # property_id would find their membership and let them in.
    check = require_permission(Permission.PROPERTY_READ)

    with pytest.raises(PropertyNotFoundError) as exc:
        await check(property_id=world.prop.id, user=world.outsider, session=db_session)

    assert exc.value.status_code == 404
    assert exc.value.code == "PROPERTY_NOT_FOUND"


async def test_missing_property_gets_404(db_session: AsyncSession, world: World) -> None:
    check = require_permission(Permission.PROPERTY_READ)

    with pytest.raises(PropertyNotFoundError) as exc:
        await check(property_id=9999, user=world.owner, session=db_session)

    assert exc.value.status_code == 404
    assert exc.value.code == "PROPERTY_NOT_FOUND"


async def test_not_yours_and_missing_look_the_same(db_session: AsyncSession, world: World) -> None:
    # The 404 only hides which ids exist if both cases are indistinguishable.
    check = require_permission(Permission.PROPERTY_READ)

    with pytest.raises(PropertyNotFoundError) as not_yours:
        await check(property_id=world.prop.id, user=world.outsider, session=db_session)
    with pytest.raises(PropertyNotFoundError) as missing:
        await check(property_id=9999, user=world.outsider, session=db_session)

    def shape(e: PropertyNotFoundError) -> tuple[type, int, str, str]:
        return (type(e), e.status_code, e.code, e.message)

    assert shape(not_yours.value) == shape(missing.value)
