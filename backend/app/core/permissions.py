"""Roles, permissions and the role rules: the only place roles map to permissions.

Code checks permissions (Permission.BOOKING_CANCEL), never role names.
"""

from enum import StrEnum
from typing import Final


class Role(StrEnum):
    OWNER = "owner"
    MANAGER = "manager"
    FRONT_DESK = "front_desk"
    VIEWER = "viewer"


class Permission(StrEnum):
    PROPERTY_READ = "property.read"
    CABIN_READ = "cabin.read"
    GUEST_READ = "guest.read"
    BOOKING_READ = "booking.read"

    GUEST_WRITE = "guest.write"
    BOOKING_CREATE = "booking.create"
    BOOKING_CHECKIN = "booking.checkin"
    BOOKING_CHECKOUT = "booking.checkout"

    BOOKING_CANCEL = "booking.cancel"
    BOOKING_EDIT_PRICE = "booking.edit_price"
    CABIN_WRITE = "cabin.write"
    PROPERTY_SETTINGS = "property.settings"
    MEMBER_INVITE = "member.invite"
    MEMBER_CHANGE_ROLE = "member.change_role"
    MEMBER_REMOVE = "member.remove"

    PROPERTY_DELETE = "property.delete"
    OWNERSHIP_TRANSFER = "ownership.transfer"


# Each role is the role below it plus its own additions.
_VIEWER: Final = frozenset(
    {
        Permission.PROPERTY_READ,
        Permission.CABIN_READ,
        Permission.GUEST_READ,
        Permission.BOOKING_READ,
    }
)
_FRONT_DESK: Final = _VIEWER | {
    Permission.GUEST_WRITE,
    Permission.BOOKING_CREATE,
    Permission.BOOKING_CHECKIN,
    Permission.BOOKING_CHECKOUT,
}
_MANAGER: Final = _FRONT_DESK | {
    Permission.BOOKING_CANCEL,
    Permission.BOOKING_EDIT_PRICE,
    Permission.CABIN_WRITE,
    Permission.PROPERTY_SETTINGS,
    Permission.MEMBER_INVITE,
    Permission.MEMBER_CHANGE_ROLE,
    Permission.MEMBER_REMOVE,
}

ROLE_PERMISSIONS: Final[dict[Role, frozenset[Permission]]] = {
    # Every permission, including ones added later.
    Role.OWNER: frozenset(Permission),
    Role.MANAGER: _MANAGER,
    Role.FRONT_DESK: _FRONT_DESK,
    Role.VIEWER: _VIEWER,
}

ROLE_RANK: Final[dict[Role, int]] = {
    Role.OWNER: 4,
    Role.MANAGER: 3,
    Role.FRONT_DESK: 2,
    Role.VIEWER: 1,
}


# Depends on member.invite. Inviting, revoking an invite, changing a role and
# removing a member all check this list, so a role without member.invite can
# do none of them, even if it holds member.change_role or member.remove.
def assignable_roles(role: Role) -> list[Role]:
    """Roles this role may grant: every role ranked below it, highest first.

    Empty for a role without member.invite. Owner is never in the list,
    because no role ranks above it; ownership only moves by transfer.
    """
    if Permission.MEMBER_INVITE not in ROLE_PERMISSIONS[role]:
        return []
    below = [r for r in Role if ROLE_RANK[r] < ROLE_RANK[role]]
    return sorted(below, key=lambda r: ROLE_RANK[r], reverse=True)
