"""Unit tests for app/core/permissions.py. No database.

SPEC is the permission table from the phase 1 plan, written out in full as
plain strings: this test is the spec, so it doesn't reuse the code's layers.
Changing who can do what means changing SPEC on purpose.
"""

import pytest

from app.core.permissions import ROLE_PERMISSIONS, ROLE_RANK, Permission, Role, assignable_roles

_READS = {"property.read", "cabin.read", "guest.read", "booking.read"}
_FRONT_DESK = {"guest.write", "booking.create", "booking.checkin", "booking.checkout"}
_MANAGER = {
    "booking.cancel",
    "booking.edit_price",
    "cabin.write",
    "property.settings",
    "member.invite",
    "member.change_role",
    "member.remove",
}
_OWNER = {"property.delete", "ownership.transfer"}

SPEC: dict[str, set[str]] = {
    "viewer": _READS,
    "front_desk": _READS | _FRONT_DESK,
    "manager": _READS | _FRONT_DESK | _MANAGER,
    "owner": _READS | _FRONT_DESK | _MANAGER | _OWNER,
}


def test_role_permissions_match_the_plan() -> None:
    actual = {role.value: {p.value for p in perms} for role, perms in ROLE_PERMISSIONS.items()}
    assert actual == SPEC


def test_every_permission_is_in_the_spec() -> None:
    # A new Permission member must be placed in SPEC on purpose.
    assert {p.value for p in Permission} == SPEC["owner"]


def test_every_role_has_permissions_and_a_rank() -> None:
    assert set(ROLE_PERMISSIONS) == set(Role)
    assert set(ROLE_RANK) == set(Role)


def test_owner_has_every_permission() -> None:
    assert ROLE_PERMISSIONS[Role.OWNER] == frozenset(Permission)


@pytest.mark.parametrize(
    ("higher", "lower"),
    [
        (Role.OWNER, Role.MANAGER),
        (Role.MANAGER, Role.FRONT_DESK),
        (Role.FRONT_DESK, Role.VIEWER),
    ],
)
def test_each_role_contains_the_role_below(higher: Role, lower: Role) -> None:
    assert ROLE_PERMISSIONS[lower] < ROLE_PERMISSIONS[higher]
    assert ROLE_RANK[lower] < ROLE_RANK[higher]


@pytest.mark.parametrize(
    ("role", "expected"),
    [
        (Role.OWNER, [Role.MANAGER, Role.FRONT_DESK, Role.VIEWER]),
        (Role.MANAGER, [Role.FRONT_DESK, Role.VIEWER]),
        (Role.FRONT_DESK, []),
        (Role.VIEWER, []),
    ],
)
def test_assignable_roles(role: Role, expected: list[Role]) -> None:
    assert assignable_roles(role) == expected


@pytest.mark.parametrize("role", list(Role))
def test_owner_is_never_assignable(role: Role) -> None:
    assert Role.OWNER not in assignable_roles(role)
