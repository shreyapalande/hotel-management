from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.api.deps import CurrentUserDep, require_permission
from app.core.permissions import Permission
from app.db import SessionDep
from app.models import Membership
from app.schemas.invitations import (
    InvitationAcceptResponse,
    InvitationCreate,
    InvitationCreatedResponse,
    InvitationPreviewResponse,
    InvitationResponse,
    InvitationTokenRequest,
)
from app.services import invitations as invitations_service

# Managing a property's invitations.
property_router = APIRouter(prefix="/properties/{property_id}/invitations", tags=["invitations"])
# The invitee's side: any logged-in user with a token. The token travels in
# the request body, never in the URL.
router = APIRouter(prefix="/invitations", tags=["invitations"])

InviteMembership = Annotated[Membership, Depends(require_permission(Permission.MEMBER_INVITE))]


@property_router.get("")
async def list_open_invitations(
    session: SessionDep, actor: InviteMembership
) -> list[InvitationResponse]:
    """Not accepted, not revoked, not expired; newest first."""
    invitations = await invitations_service.list_open_invitations(session, actor.property_id)
    return [InvitationResponse.model_validate(i) for i in invitations]


@property_router.post("", status_code=status.HTTP_201_CREATED)
async def create_invitation(
    body: InvitationCreate, session: SessionDep, actor: InviteMembership
) -> InvitationCreatedResponse:
    """Returns the token this one time. An open invite for the same email is revoked."""
    invitation, token = await invitations_service.create_invitation(
        session, actor, body.email, body.role
    )
    return InvitationCreatedResponse(
        **InvitationResponse.model_validate(invitation).model_dump(), token=token
    )


@property_router.delete("/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_invitation(
    invitation_id: int, session: SessionDep, actor: InviteMembership
) -> None:
    await invitations_service.revoke_invitation(session, actor, invitation_id)


@router.post("/preview")
async def preview_invitation(
    body: InvitationTokenRequest, session: SessionDep, user: CurrentUserDep
) -> InvitationPreviewResponse:
    """What the invite is for, so the page can show "Join X as Y"."""
    invitation, property_name = await invitations_service.preview_invitation(session, body.token)
    return InvitationPreviewResponse(
        property_name=property_name,
        role=invitation.role,
        email=invitation.email,
        expires_at=invitation.expires_at,
    )


@router.post("/accept")
async def accept_invitation(
    body: InvitationTokenRequest, session: SessionDep, user: CurrentUserDep
) -> InvitationAcceptResponse:
    membership = await invitations_service.accept_invitation(session, user, body.token)
    return InvitationAcceptResponse(property_id=membership.property_id, role=membership.role)
