"""The member role rules, calling the service directly. Step 6 tests the same
rules again through HTTP, as part of the permission matrix."""

from dataclasses import dataclass

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.permissions import Role
from app.models import Membership, Property, User
from app.services.members import (
    CannotChangeOwnRoleError,
    CannotRemoveOwnerError,
    CannotRemoveSelfError,
    MemberNotFoundError,
    RoleNotAssignableError,
    change_role,
    list_members,
    remove_member,
)


@dataclass
class World:
    lodge: Property
    members: dict[str, Membership]  # by name: owner, manager, manager2, front_desk, viewer
    other_viewer: Membership  # a member of another property


async def _member(db: AsyncSession, prop: Property, name: str, role: Role) -> Membership:
    user = User(email=f"{name}@example.com", password_hash="x", full_name=name)
    db.add(user)
    await db.flush()
    membership = Membership(user_id=user.id, property_id=prop.id, role=role)
    db.add(membership)
    await db.flush()
    return membership


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    lodge = Property(name="Lakeside Lodge")
    other = Property(name="Other Hotel")
    db_session.add_all([lodge, other])
    await db_session.flush()

    members = {
        "owner": await _member(db_session, lodge, "owner", Role.OWNER),
        # Names chosen so the two managers sort by name: "anna" before "manager".
        "manager": await _member(db_session, lodge, "manager", Role.MANAGER),
        "manager2": await _member(db_session, lodge, "anna", Role.MANAGER),
        "front_desk": await _member(db_session, lodge, "front_desk", Role.FRONT_DESK),
        "viewer": await _member(db_session, lodge, "viewer", Role.VIEWER),
    }
    await _member(db_session, other, "other_owner", Role.OWNER)
    other_viewer = await _member(db_session, other, "other_viewer", Role.VIEWER)
    return World(lodge=lodge, members=members, other_viewer=other_viewer)


async def _role(db: AsyncSession, membership_id: int) -> Role | None:
    # A column select reads the database, not the copy in the session.
    return await db.scalar(select(Membership.role).where(Membership.id == membership_id))


# --- list_members ---


async def test_list_members_highest_role_first_then_name(
    db_session: AsyncSession, world: World
) -> None:
    rows = await list_members(db_session, world.lodge.id)

    assert [(user.full_name, m.role) for m, user in rows] == [
        ("owner", Role.OWNER),
        ("anna", Role.MANAGER),
        ("manager", Role.MANAGER),
        ("front_desk", Role.FRONT_DESK),
        ("viewer", Role.VIEWER),
    ]  # other_viewer belongs to another property


# --- change_role ---


@pytest.mark.parametrize(
    ("actor", "target", "new_role"),
    [
        ("manager", "viewer", Role.FRONT_DESK),
        ("manager", "front_desk", Role.VIEWER),
        ("owner", "viewer", Role.MANAGER),
        ("owner", "manager", Role.VIEWER),
    ],
)
async def test_change_role_allowed(
    db_session: AsyncSession, world: World, actor: str, target: str, new_role: Role
) -> None:
    target_m = world.members[target]

    membership, user = await change_role(
        db_session, world.members[actor], target_m.user_id, new_role
    )

    assert membership.role == new_role
    assert user.id == target_m.user_id
    assert await _role(db_session, target_m.id) == new_role


@pytest.mark.parametrize(
    ("actor", "target", "new_role", "error"),
    [
        ("owner", "owner", Role.MANAGER, CannotChangeOwnRoleError),
        ("manager", "manager", Role.VIEWER, CannotChangeOwnRoleError),
        ("manager", "manager2", Role.VIEWER, RoleNotAssignableError),  # equal rank
        ("manager", "owner", Role.VIEWER, RoleNotAssignableError),  # demote the Owner
        ("manager", "viewer", Role.MANAGER, RoleNotAssignableError),  # promote to own rank
        ("owner", "viewer", Role.OWNER, RoleNotAssignableError),  # Owner only by transfer
        ("front_desk", "viewer", Role.FRONT_DESK, RoleNotAssignableError),
    ],
)
async def test_change_role_refused(
    db_session: AsyncSession,
    world: World,
    actor: str,
    target: str,
    new_role: Role,
    error: type[AppError],
) -> None:
    target_m = world.members[target]
    before = target_m.role

    with pytest.raises(error):
        await change_role(db_session, world.members[actor], target_m.user_id, new_role)

    assert await _role(db_session, target_m.id) == before


async def test_change_role_of_another_propertys_member_is_404(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(MemberNotFoundError):
        await change_role(
            db_session, world.members["owner"], world.other_viewer.user_id, Role.FRONT_DESK
        )

    assert await _role(db_session, world.other_viewer.id) == Role.VIEWER


async def test_change_role_of_unknown_user_is_404(db_session: AsyncSession, world: World) -> None:
    with pytest.raises(MemberNotFoundError):
        await change_role(db_session, world.members["owner"], 999999, Role.VIEWER)


# --- remove_member ---


@pytest.mark.parametrize(
    ("actor", "target"),
    [("manager", "viewer"), ("manager", "front_desk"), ("owner", "manager")],
)
async def test_remove_allowed(
    db_session: AsyncSession, world: World, actor: str, target: str
) -> None:
    target_m = world.members[target]

    await remove_member(db_session, world.members[actor], target_m.user_id)

    assert await _role(db_session, target_m.id) is None  # row gone


@pytest.mark.parametrize(
    ("actor", "target", "error"),
    [
        ("owner", "owner", CannotRemoveSelfError),  # self is checked first
        ("viewer", "viewer", CannotRemoveSelfError),
        ("manager", "owner", CannotRemoveOwnerError),
        ("manager", "manager2", RoleNotAssignableError),
        ("front_desk", "viewer", RoleNotAssignableError),
    ],
)
async def test_remove_refused(
    db_session: AsyncSession, world: World, actor: str, target: str, error: type[AppError]
) -> None:
    target_m = world.members[target]

    with pytest.raises(error):
        await remove_member(db_session, world.members[actor], target_m.user_id)

    assert await _role(db_session, target_m.id) == target_m.role  # still there


async def test_remove_another_propertys_member_is_404(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(MemberNotFoundError):
        await remove_member(db_session, world.members["owner"], world.other_viewer.user_id)

    assert await _role(db_session, world.other_viewer.id) == Role.VIEWER
