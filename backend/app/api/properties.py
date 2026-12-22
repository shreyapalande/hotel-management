from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.api.deps import CurrentUserDep, require_permission
from app.core.permissions import ROLE_PERMISSIONS, Permission, assignable_roles
from app.db import SessionDep
from app.models import Membership
from app.schemas.properties import (
    PropertyAccessResponse,
    PropertyCreate,
    PropertyListItem,
    PropertyResponse,
    PropertySettingsUpdate,
)
from app.services import properties as properties_service

router = APIRouter(prefix="/properties", tags=["properties"])

# The caller's membership, after require_permission has checked it.
ReadMembership = Annotated[Membership, Depends(require_permission(Permission.PROPERTY_READ))]
SettingsMembership = Annotated[
    Membership, Depends(require_permission(Permission.PROPERTY_SETTINGS))
]


@router.get("")
async def list_properties(session: SessionDep, user: CurrentUserDep) -> list[PropertyListItem]:
    """Your properties, each with your role there, sorted by name."""
    rows = await properties_service.list_properties_for_user(session, user)
    return [PropertyListItem(id=prop.id, name=prop.name, role=role) for prop, role in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_property(
    body: PropertyCreate, session: SessionDep, user: CurrentUserDep
) -> PropertyResponse:
    """Create a property; you become its Owner."""
    prop = await properties_service.create_property(session, user, body)
    return PropertyResponse.model_validate(prop)


@router.get("/{property_id}")
async def get_property(session: SessionDep, membership: ReadMembership) -> PropertyResponse:
    prop = await properties_service.get_property(session, membership.property_id)
    return PropertyResponse.model_validate(prop)


@router.patch("/{property_id}")
async def update_settings(
    body: PropertySettingsUpdate, session: SessionDep, membership: SettingsMembership
) -> PropertyResponse:
    """Change booking settings. Fields left out keep their value."""
    prop = await properties_service.get_property(session, membership.property_id)
    prop = await properties_service.update_settings(session, prop, body)
    return PropertyResponse.model_validate(prop)


@router.get("/{property_id}/me")
async def my_access(membership: ReadMembership) -> PropertyAccessResponse:
    """Your role here, what it allows, and which roles you may grant."""
    return PropertyAccessResponse(
        role=membership.role,
        permissions=sorted(ROLE_PERMISSIONS[membership.role]),
        assignable_roles=assignable_roles(membership.role),
    )
