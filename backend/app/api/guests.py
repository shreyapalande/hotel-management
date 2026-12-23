from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.deps import require_permission
from app.core.permissions import Permission
from app.db import SessionDep
from app.models import Membership
from app.schemas.guests import GuestCreate, GuestListParams, GuestResponse, GuestUpdate
from app.schemas.pagination import Page
from app.services import guests as guests_service

router = APIRouter(prefix="/properties/{property_id}/guests", tags=["guests"])

# The caller's membership, after require_permission has checked it. Services
# get actor.property_id, the property the permission was checked for.
ReadMembership = Annotated[Membership, Depends(require_permission(Permission.GUEST_READ))]
WriteMembership = Annotated[Membership, Depends(require_permission(Permission.GUEST_WRITE))]


@router.get("")
async def list_guests(
    params: Annotated[GuestListParams, Query()], session: SessionDep, actor: ReadMembership
) -> Page[GuestResponse]:
    """q searches name, email and phone."""
    rows, total = await guests_service.list_guests(session, actor.property_id, params)
    return Page(
        items=[GuestResponse.model_validate(g) for g in rows],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_guest(
    body: GuestCreate, session: SessionDep, actor: WriteMembership
) -> GuestResponse:
    guest = await guests_service.create_guest(session, actor.property_id, body)
    return GuestResponse.model_validate(guest)


@router.get("/{guest_id}")
async def get_guest(guest_id: int, session: SessionDep, actor: ReadMembership) -> GuestResponse:
    guest = await guests_service.get_guest(session, actor.property_id, guest_id)
    return GuestResponse.model_validate(guest)


@router.patch("/{guest_id}")
async def update_guest(
    guest_id: int, body: GuestUpdate, session: SessionDep, actor: WriteMembership
) -> GuestResponse:
    """Send only the fields to change. null clears email, phone, nationality or notes."""
    guest = await guests_service.update_guest(session, actor.property_id, guest_id, body)
    return GuestResponse.model_validate(guest)
