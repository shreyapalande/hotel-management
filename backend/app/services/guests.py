from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Guest
from app.schemas.guests import GuestCreate, GuestListParams, GuestUpdate
from app.services.auth import normalize_email
from app.services.pagination import paginate

EMAIL_CONSTRAINT = "uq_guests_property_id_email"


class GuestNotFoundError(AppError):
    status_code = 404
    code = "GUEST_NOT_FOUND"
    message = "Guest not found"


class GuestEmailTakenError(AppError):
    status_code = 409
    code = "GUEST_EMAIL_TAKEN"
    message = "Another guest at this property already has this email"


# The only columns a list can be sorted by: the user's text never reaches
# getattr() or text().
SORTS = {
    "name": Guest.full_name,
    "created_at": Guest.created_at,
}


async def list_guests(
    session: AsyncSession, property_id: int, params: GuestListParams
) -> tuple[list[Guest], int]:
    stmt = select(Guest).where(Guest.property_id == property_id)
    # The schema strips q, so blank or spaces-only means no filter.
    if params.q:
        # autoescape: % and _ are LIKE wildcards. Without it, searching "%"
        # returns every guest.
        stmt = stmt.where(
            or_(
                Guest.full_name.icontains(params.q, autoescape=True),
                Guest.email.icontains(params.q, autoescape=True),
                Guest.phone.icontains(params.q, autoescape=True),
            )
        )

    # The schema allows only known sorts, so the lookup can't fail.
    key = params.sort.removeprefix("-")
    sort_column = SORTS[key].desc() if params.sort.startswith("-") else SORTS[key]
    # id last: rows that tie on the sort key still have one fixed order, so
    # no row appears on two pages or on none.
    stmt = stmt.order_by(sort_column, Guest.id)
    return await paginate(session, stmt, params)


async def _commit_or_email_taken(session: AsyncSession) -> None:
    # The email isn't checked first: two requests could both find it free.
    # The unique constraint decides. No rollback() here: get_session closes
    # the session, which discards the failed transaction.
    try:
        await session.commit()
    except IntegrityError as e:
        # Only the email constraint means "taken"; anything else is a real error.
        if EMAIL_CONSTRAINT not in str(e.orig):
            raise
        raise GuestEmailTakenError from e


async def create_guest(session: AsyncSession, property_id: int, data: GuestCreate) -> Guest:
    values = data.model_dump()
    if values["email"] is not None:
        values["email"] = normalize_email(values["email"])
    guest = Guest(property_id=property_id, **values)
    session.add(guest)
    await _commit_or_email_taken(session)
    return guest


async def get_guest(session: AsyncSession, property_id: int, guest_id: int) -> Guest:
    # Both ids: guest_id alone would let hotel A read hotel B's guest.
    guest = await session.scalar(
        select(Guest).where(Guest.property_id == property_id, Guest.id == guest_id)
    )
    if guest is None:
        raise GuestNotFoundError
    return guest


async def update_guest(
    session: AsyncSession, property_id: int, guest_id: int, data: GuestUpdate
) -> Guest:
    # No row lock, unlike cabins: no rule here compares two fields, and the
    # unique constraint catches two edits racing to the same email.
    guest = await get_guest(session, property_id, guest_id)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("email") is not None:
        changes["email"] = normalize_email(changes["email"])
    for key, value in changes.items():
        setattr(guest, key, value)
    await _commit_or_email_taken(session)
    return guest
