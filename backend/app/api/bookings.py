from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.deps import require_permission
from app.core.dates import today_in
from app.core.permissions import Permission
from app.db import SessionDep
from app.models import Membership
from app.schemas.bookings import (
    AvailabilityItem,
    AvailabilityParams,
    AvailableCabin,
    BookingCreate,
    BookingListParams,
    BookingResponse,
    CheckInQuote,
    CheckInRequest,
    TodayResponse,
)
from app.schemas.pagination import Page
from app.services import bookings as bookings_service
from app.services.properties import get_property

router = APIRouter(prefix="/properties/{property_id}/bookings", tags=["bookings"])
# Availability is about cabins, not bookings: its own path, not
# /bookings/availability next to /bookings/{booking_id}. The same for today.
property_router = APIRouter(prefix="/properties/{property_id}", tags=["bookings"])

# The caller's membership, after require_permission has checked it. Services
# get actor.property_id, the property the permission was checked for.
ReadMembership = Annotated[Membership, Depends(require_permission(Permission.BOOKING_READ))]
CreateMembership = Annotated[Membership, Depends(require_permission(Permission.BOOKING_CREATE))]
CancelMembership = Annotated[Membership, Depends(require_permission(Permission.BOOKING_CANCEL))]
CheckInMembership = Annotated[Membership, Depends(require_permission(Permission.BOOKING_CHECKIN))]
CheckOutMembership = Annotated[Membership, Depends(require_permission(Permission.BOOKING_CHECKOUT))]


@property_router.get("/availability")
async def check_availability(
    params: Annotated[AvailabilityParams, Query()], session: SessionDep, actor: ReadMembership
) -> list[AvailabilityItem]:
    """Free cabins for these dates and guests, each with the finished price."""
    prop = await get_property(session, actor.property_id)
    # "Today" in the property's timezone, not the server's.
    today = today_in(prop.timezone)
    rows = await bookings_service.check_availability(session, prop, params, today)
    return [
        AvailabilityItem(
            cabin=AvailableCabin.model_validate(cabin),
            nights=price.nights,
            cabin_price=price.cabin_price,
            extras_price=price.extras_price,
            total_price=price.total_price,
        )
        for cabin, price in rows
    ]


@property_router.get("/today")
async def get_today(session: SessionDep, actor: ReadMembership) -> TodayResponse:
    """Arrivals (late ones too), departures (overdue ones too) and guests staying."""
    prop = await get_property(session, actor.property_id)
    # "Today" in the property's timezone, not the server's.
    board = await bookings_service.list_today(session, prop, today_in(prop.timezone))
    return TodayResponse.model_validate(board)


@router.get("")
async def list_bookings(
    params: Annotated[BookingListParams, Query()], session: SessionDep, actor: ReadMembership
) -> Page[BookingResponse]:
    """Newest check-in first by default. date_from/date_to match every stay
    that touches the period."""
    rows, total = await bookings_service.list_bookings(session, actor.property_id, params)
    return Page(
        items=[BookingResponse.model_validate(b) for b in rows],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )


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


@router.get("/{booking_id}")
async def get_booking(
    booking_id: int, session: SessionDep, actor: ReadMembership
) -> BookingResponse:
    booking = await bookings_service.get_booking(session, actor.property_id, booking_id)
    return BookingResponse.model_validate(booking)


@router.post("/{booking_id}/cancel")
async def cancel_booking(
    booking_id: int, session: SessionDep, actor: CancelMembership
) -> BookingResponse:
    """Only an unconfirmed booking; otherwise 409 INVALID_STATUS."""
    booking = await bookings_service.cancel_booking(session, actor.property_id, booking_id)
    # Reloaded for the cabin and guest names (selectinload).
    booking = await bookings_service.get_booking(session, actor.property_id, booking.id)
    return BookingResponse.model_validate(booking)


@router.get("/{booking_id}/check-in")
async def get_check_in_quote(
    booking_id: int, session: SessionDep, actor: CheckInMembership
) -> CheckInQuote:
    """What to charge, with and without adding breakfast."""
    prop = await get_property(session, actor.property_id)
    prices = await bookings_service.quote_check_in(session, prop, booking_id)
    return CheckInQuote.model_validate(prices)


@router.post("/{booking_id}/check-in")
async def check_in(
    booking_id: int, body: CheckInRequest, session: SessionDep, actor: CheckInMembership
) -> BookingResponse:
    """409: INVALID_STATUS, TOO_EARLY, STAY_ENDED, TOTAL_CHANGED or CABIN_OCCUPIED."""
    prop = await get_property(session, actor.property_id)
    booking = await bookings_service.check_in(
        session,
        prop,
        booking_id,
        add_breakfast=body.add_breakfast,
        amount_paid=body.amount_paid,
        now=datetime.now(UTC),
    )
    # Reloaded for the cabin and guest names (selectinload).
    booking = await bookings_service.get_booking(session, actor.property_id, booking.id)
    return BookingResponse.model_validate(booking)


@router.post("/{booking_id}/check-out")
async def check_out(
    booking_id: int, session: SessionDep, actor: CheckOutMembership
) -> BookingResponse:
    """Only a checked-in booking; otherwise 409 INVALID_STATUS."""
    prop = await get_property(session, actor.property_id)
    booking = await bookings_service.check_out(session, prop, booking_id, now=datetime.now(UTC))
    # Reloaded for the cabin and guest names (selectinload).
    booking = await bookings_service.get_booking(session, actor.property_id, booking.id)
    return BookingResponse.model_validate(booking)
