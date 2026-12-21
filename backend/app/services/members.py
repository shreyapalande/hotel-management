"""Team members of a property, and the role rules.

The router has already checked the permission (member.change_role or
member.remove) with require_permission and passes the caller's Membership in
as `actor`. This module checks the role rules on top of that.
"""

from sqlalchemy import case, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.permissions import ROLE_RANK, Role, assignable_roles
from app.models import Membership, User


class MemberNotFoundError(AppError):
    status_code = 404
    code = "MEMBER_NOT_FOUND"
    message = "Member not found"


class CannotChangeOwnRoleError(AppError):
    status_code = 403
    code = "CANNOT_CHANGE_OWN_ROLE"
    message = "You can't change your own role"


class CannotRemoveSelfError(AppError):
    status_code = 403
    code = "CANNOT_REMOVE_SELF"
    message = "You can't remove yourself"


class CannotRemoveOwnerError(AppError):
    status_code = 403
    code = "CANNOT_REMOVE_OWNER"
    message = "The Owner can't be removed"


class RoleNotAssignableError(AppError):
    status_code = 403
    code = "ROLE_NOT_ASSIGNABLE"
    message = "You can only manage roles below your own"


async def list_members(session: AsyncSession, property_id: int) -> list[tuple[Membership, User]]:
    """Every member with their user, highest role first, then by name."""
    # The rank comes from ROLE_RANK, so the order can't drift from the rules.
    rank = case(ROLE_RANK, value=Membership.role)
    stmt = (
        select(Membership, User)
        .join(User, User.id == Membership.user_id)
        .where(Membership.property_id == property_id)
        .order_by(rank.desc(), User.full_name, User.id)
    )
    result = await session.execute(stmt)
    return list(result.all())


async def _load_target(
    session: AsyncSession, actor: Membership, target_user_id: int
) -> tuple[Membership, User]:
    """The target's membership in the actor's property, row locked.

    Filtering by property_id as well as user_id is what stops a Manager of
    hotel A from reaching hotel B's member through A's URL. The lock stops
    another request changing the row between our checks and our write.
    """
    stmt = (
        select(Membership, User)
        .join(User, User.id == Membership.user_id)
        .where(
            Membership.property_id == actor.property_id,
            Membership.user_id == target_user_id,
        )
        .with_for_update(of=Membership)
    )
    row = (await session.execute(stmt)).one_or_none()
    if row is None:
        raise MemberNotFoundError
    return row[0], row[1]


async def change_role(
    session: AsyncSession, actor: Membership, target_user_id: int, new_role: Role
) -> tuple[Membership, User]:
    """Both the target's current role and the new one must be below the
    actor's rank. That also covers the Owner, who is never assignable."""
    if target_user_id == actor.user_id:
        raise CannotChangeOwnRoleError
    membership, user = await _load_target(session, actor, target_user_id)
    allowed = assignable_roles(actor.role)
    if membership.role not in allowed or new_role not in allowed:
        raise RoleNotAssignableError
    membership.role = new_role
    await session.commit()
    return membership, user


async def remove_member(session: AsyncSession, actor: Membership, target_user_id: int) -> None:
    if target_user_id == actor.user_id:
        raise CannotRemoveSelfError
    membership, _ = await _load_target(session, actor, target_user_id)
    # Before the rank check, so the Owner case gets its own message.
    if membership.role == Role.OWNER:
        raise CannotRemoveOwnerError
    if membership.role not in assignable_roles(actor.role):
        raise RoleNotAssignableError
    await session.delete(membership)
    await session.commit()
