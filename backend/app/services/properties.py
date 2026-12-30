from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.permissions import Role
from app.models import Membership, Property, User
from app.schemas.properties import PropertyCreate, PropertySettingsUpdate


class PropertyNotFoundError(AppError):
    # Also raised by require_permission for non-members: the same 404 either
    # way, so the API doesn't reveal which property ids exist.
    status_code = 404
    code = "PROPERTY_NOT_FOUND"
    message = "Property not found"


class DemoNotAllowedError(AppError):
    status_code = 403
    code = "DEMO_NOT_ALLOWED"
    message = "Demo users can't create properties"


class InvalidNightsRangeError(AppError):
    status_code = 422
    code = "INVALID_NIGHTS_RANGE"
    message = "min_nights cannot be greater than max_nights"


class InvalidCheckTimesError(AppError):
    status_code = 422
    code = "INVALID_CHECK_TIMES"
    message = "Check-out can't be later than check-in"


async def create_property(session: AsyncSession, user: User, data: PropertyCreate) -> Property:
    """Create a property and make `user` its Owner, in one transaction."""
    if user.is_demo:
        raise DemoNotAllowedError
    prop = Property(name=data.name, timezone=data.timezone)
    session.add(prop)
    await session.flush()  # prop.id exists now; nothing is committed yet
    session.add(Membership(user_id=user.id, property_id=prop.id, role=Role.OWNER))
    await session.commit()  # both rows, or (on error, via get_session) neither
    return prop


async def list_properties_for_user(
    session: AsyncSession, user: User
) -> list[tuple[Property, Role]]:
    """Every property the user belongs to, with their role there, sorted by name."""
    stmt = (
        select(Property, Membership.role)
        .join(Membership, Membership.property_id == Property.id)
        .where(Membership.user_id == user.id)
        # id breaks ties, so equal names keep a stable order.
        .order_by(Property.name, Property.id)
    )
    result = await session.execute(stmt)
    return list(result.all())


async def get_property(session: AsyncSession, property_id: int) -> Property:
    """Load a property by id. Called after require_permission has passed, so it
    exists, unless it was deleted in between."""
    prop = await session.get(Property, property_id)
    if prop is None:
        raise PropertyNotFoundError
    return prop


async def update_settings(
    session: AsyncSession, property_id: int, data: PropertySettingsUpdate
) -> Property:
    """Apply only the fields that were sent, then check the combined values."""
    # Locked: two Managers who each change one of a pair would both pass the
    # checks below against the old values, and the database CHECK would then
    # give the second one a 500. key_share: FOR NO KEY UPDATE, so new bookings,
    # which reference this row, don't wait. populate_existing: if this session
    # has already loaded the property, its old values must not be reused.
    prop = await session.scalar(
        select(Property)
        .where(Property.id == property_id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )
    if prop is None:
        raise PropertyNotFoundError
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(prop, field, value)
    # Checked on the merged values, before commit: a clear 422 instead of a
    # 500 from the database CHECK. On error, get_session rolls back the changes.
    if prop.min_nights > prop.max_nights:
        raise InvalidNightsRangeError
    if prop.check_out_time > prop.check_in_time:
        raise InvalidCheckTimesError
    await session.commit()
    return prop
