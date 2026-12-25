from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.deps import require_permission
from app.core.dates import today_in
from app.core.permissions import Permission
from app.db import SessionDep
from app.models import Membership
from app.schemas.cabins import CabinCreate, CabinListParams, CabinResponse, CabinUpdate
from app.schemas.pagination import Page
from app.services import cabins as cabins_service
from app.services.properties import get_property

router = APIRouter(prefix="/properties/{property_id}/cabins", tags=["cabins"])

# The caller's membership, after require_permission has checked it. Services
# get actor.property_id, the property the permission was checked for.
ReadMembership = Annotated[Membership, Depends(require_permission(Permission.CABIN_READ))]
WriteMembership = Annotated[Membership, Depends(require_permission(Permission.CABIN_WRITE))]


@router.get("")
async def list_cabins(
    params: Annotated[CabinListParams, Query()], session: SessionDep, actor: ReadMembership
) -> Page[CabinResponse]:
    """Active cabins by default; status=archived or all for the others."""
    rows, total = await cabins_service.list_cabins(session, actor.property_id, params)
    return Page(
        items=[CabinResponse.model_validate(c) for c in rows],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_cabin(
    body: CabinCreate, session: SessionDep, actor: WriteMembership
) -> CabinResponse:
    cabin = await cabins_service.create_cabin(session, actor.property_id, body)
    return CabinResponse.model_validate(cabin)


@router.get("/{cabin_id}")
async def get_cabin(cabin_id: int, session: SessionDep, actor: ReadMembership) -> CabinResponse:
    """Archived cabins included."""
    cabin = await cabins_service.get_cabin(session, actor.property_id, cabin_id)
    return CabinResponse.model_validate(cabin)


@router.patch("/{cabin_id}")
async def update_cabin(
    cabin_id: int, body: CabinUpdate, session: SessionDep, actor: WriteMembership
) -> CabinResponse:
    """Send only the fields to change. image_url: null removes the photo."""
    cabin = await cabins_service.update_cabin(session, actor.property_id, cabin_id, body)
    return CabinResponse.model_validate(cabin)


@router.delete("/{cabin_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_cabin(cabin_id: int, session: SessionDep, actor: WriteMembership) -> None:
    """Archives the cabin; nothing is deleted. Archiving twice changes nothing.
    409 CABIN_HAS_BOOKINGS while a guest is staying or a booking is upcoming."""
    prop = await get_property(session, actor.property_id)
    # "Today" in the property's timezone, not the server's.
    today = today_in(prop.timezone)
    await cabins_service.archive_cabin(session, actor.property_id, cabin_id, today)


@router.post("/{cabin_id}/restore")
async def restore_cabin(
    cabin_id: int, session: SessionDep, actor: WriteMembership
) -> CabinResponse:
    cabin = await cabins_service.restore_cabin(session, actor.property_id, cabin_id)
    return CabinResponse.model_validate(cabin)
