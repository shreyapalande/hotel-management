from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.api.deps import require_permission
from app.core.dates import today_in
from app.core.permissions import Permission
from app.db import SessionDep
from app.models import Membership
from app.schemas.bookings import BookingCreate, BookingResponse
from app.services import bookings as bookings_service
from app.services.properties import get_property

router = APIRouter(prefix="/properties/{property_id}/bookings", tags=["bookings"])

# The caller's membership, after require_permission has checked it. Services
# get actor.property_id, the property the permission was checked for.
CreateMembership = Annotated[Membership, Depends(require_permission(Permission.BOOKING_CREATE))]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_booking(
    body: BookingCreate, session: SessionDep, actor: CreateMembership
) -> BookingResponse:
    """The server calculates the prices; the body has no price fields."""
    prop = await get_property(session, actor.property_id)
    # "Today" in the property's timezone, not the server's.
    today = today_in(prop.timezone)
    booking = await bookings_service.create_booking(session, prop, actor.user_id, body, today)
    # Reloaded for the cabin and guest names (selectinload).
    booking = await bookings_service.get_booking(session, actor.property_id, booking.id)
    return BookingResponse.model_validate(booking)
