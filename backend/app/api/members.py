from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.api.deps import require_permission
from app.core.permissions import Permission
from app.db import SessionDep
from app.models import Membership, User
from app.schemas.members import MemberResponse, MemberRoleUpdate
from app.services import members as members_service

router = APIRouter(prefix="/properties/{property_id}/members", tags=["members"])

ReadMembership = Annotated[Membership, Depends(require_permission(Permission.PROPERTY_READ))]
ChangeRoleMembership = Annotated[
    Membership, Depends(require_permission(Permission.MEMBER_CHANGE_ROLE))
]
RemoveMembership = Annotated[Membership, Depends(require_permission(Permission.MEMBER_REMOVE))]


def _member_response(membership: Membership, user: User) -> MemberResponse:
    return MemberResponse(
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        role=membership.role,
        created_at=membership.created_at,
    )


@router.get("")
async def list_members(session: SessionDep, actor: ReadMembership) -> list[MemberResponse]:
    """Everyone at this property, highest role first."""
    rows = await members_service.list_members(session, actor.property_id)
    return [_member_response(m, u) for m, u in rows]


@router.patch("/{user_id}")
async def change_role(
    user_id: int, body: MemberRoleUpdate, session: SessionDep, actor: ChangeRoleMembership
) -> MemberResponse:
    membership, user = await members_service.change_role(session, actor, user_id, body.role)
    return _member_response(membership, user)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_member(user_id: int, session: SessionDep, actor: RemoveMembership) -> None:
    await members_service.remove_member(session, actor, user_id)
