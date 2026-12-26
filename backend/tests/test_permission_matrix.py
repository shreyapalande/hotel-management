"""The permission matrix: every route under /properties/{property_id}, called
by every role and by an outsider.

Expected status: 404 for the outsider (not a member), `action.ok` when the
caller's role has `action.permission`, 403 otherwise. The expectation comes
from ROLE_PERMISSIONS, so editing a role's permissions changes exactly the
cases it should. The route coverage test fails when a route has no row.
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dates import today_in
from app.core.permissions import ROLE_PERMISSIONS, Permission, Role
from app.main import create_app
from app.models import Booking, BookingStatus, Cabin, Guest, Invitation, Membership, Property, User
from tests.factories import (
    add_member,
    auth_headers,
    make_booking,
    make_cabin,
    make_guest,
    make_invitation,
    make_property,
    make_user,
)

PREFIX = "/api/v1/properties/{property_id}"


@dataclass(frozen=True)
class Action:
    name: str
    method: str
    path: str  # the route template, exactly as FastAPI stores it
    permission: Permission
    ok: int  # status when allowed
    json: dict[str, Any] | None = None
    # For bodies that need the world's ids or today's date; used instead of json.
    body: "Callable[[World], dict[str, Any]] | None" = None
    # Query parameters, for GET routes that require some.
    query: "Callable[[World], dict[str, Any]] | None" = None
    # Changes the world first, for actions that need another starting state.
    prepare: "Callable[[World], None] | None" = None


def _availability_query(world: "World") -> dict[str, Any]:
    check_in = today_in(world.prop.timezone) + timedelta(days=7)
    return {
        "check_in": check_in.isoformat(),
        "check_out": (check_in + timedelta(days=2)).isoformat(),
        "num_guests": 1,
    }


def _booking_body(world: "World") -> dict[str, Any]:
    # Counted from today, never a fixed date: the route uses the real clock.
    # Each role's case runs in its own rolled-back transaction, so they can't
    # overlap each other.
    check_in = today_in(world.prop.timezone) + timedelta(days=7)
    return {
        "cabin_id": world.cabin.id,
        "guest_id": world.guest.id,
        "check_in": check_in.isoformat(),
        "check_out": (check_in + timedelta(days=2)).isoformat(),
        "num_guests": 1,
    }


def _check_in_body(world: "World") -> dict[str, Any]:
    return {"amount_paid": str(world.booking.total_price)}


def _guest_is_checked_in(world: "World") -> None:
    world.booking.status = BookingStatus.CHECKED_IN


# Bodies are ones the lowest allowed role (Manager) may send, so an allowed
# case can't fail on a role rule instead of the permission.
ACTIONS = [
    Action("get property", "GET", PREFIX, Permission.PROPERTY_READ, 200),
    Action(
        "invite",
        "POST",
        f"{PREFIX}/invitations",
        Permission.MEMBER_INVITE,
        201,
        {"email": "new@example.com", "role": "viewer"},
    ),
    Action(
        "update settings",
        "PATCH",
        PREFIX,
        Permission.PROPERTY_SETTINGS,
        200,
        {"max_nights": 30},
    ),
    Action("my access", "GET", f"{PREFIX}/me", Permission.PROPERTY_READ, 200),
    Action("list members", "GET", f"{PREFIX}/members", Permission.PROPERTY_READ, 200),
    Action(
        "change role",
        "PATCH",
        f"{PREFIX}/members/{{user_id}}",
        Permission.MEMBER_CHANGE_ROLE,
        200,
        {"role": "front_desk"},
    ),
    Action(
        "remove member",
        "DELETE",
        f"{PREFIX}/members/{{user_id}}",
        Permission.MEMBER_REMOVE,
        204,
    ),
    Action("list invitations", "GET", f"{PREFIX}/invitations", Permission.MEMBER_INVITE, 200),
    Action(
        "revoke invitation",
        "DELETE",
        f"{PREFIX}/invitations/{{invitation_id}}",
        Permission.MEMBER_INVITE,
        204,
    ),
    Action("list cabins", "GET", f"{PREFIX}/cabins", Permission.CABIN_READ, 200),
    Action(
        "create cabin",
        "POST",
        f"{PREFIX}/cabins",
        Permission.CABIN_WRITE,
        201,
        {"name": "New Cabin", "max_capacity": 2, "regular_price": "100.00"},
    ),
    Action("get cabin", "GET", f"{PREFIX}/cabins/{{cabin_id}}", Permission.CABIN_READ, 200),
    Action(
        "update cabin",
        "PATCH",
        f"{PREFIX}/cabins/{{cabin_id}}",
        Permission.CABIN_WRITE,
        200,
        {"max_capacity": 3},
    ),
    Action(
        "archive cabin",
        "DELETE",
        f"{PREFIX}/cabins/{{cabin_id}}",
        Permission.CABIN_WRITE,
        204,
    ),
    Action(
        "restore cabin",
        "POST",
        f"{PREFIX}/cabins/{{cabin_id}}/restore",
        Permission.CABIN_WRITE,
        200,
    ),
    Action("list guests", "GET", f"{PREFIX}/guests", Permission.GUEST_READ, 200),
    Action(
        "create guest",
        "POST",
        f"{PREFIX}/guests",
        Permission.GUEST_WRITE,
        201,
        {"full_name": "New Guest"},
    ),
    Action("get guest", "GET", f"{PREFIX}/guests/{{guest_id}}", Permission.GUEST_READ, 200),
    Action(
        "update guest",
        "PATCH",
        f"{PREFIX}/guests/{{guest_id}}",
        Permission.GUEST_WRITE,
        200,
        {"phone": "+1 555 0100"},
    ),
    Action(
        "create booking",
        "POST",
        f"{PREFIX}/bookings",
        Permission.BOOKING_CREATE,
        201,
        body=_booking_body,
    ),
    Action(
        "availability",
        "GET",
        f"{PREFIX}/availability",
        Permission.BOOKING_READ,
        200,
        query=_availability_query,
    ),
    Action("today", "GET", f"{PREFIX}/today", Permission.BOOKING_READ, 200),
    Action("list bookings", "GET", f"{PREFIX}/bookings", Permission.BOOKING_READ, 200),
    Action("get booking", "GET", f"{PREFIX}/bookings/{{booking_id}}", Permission.BOOKING_READ, 200),
    Action(
        "cancel booking",
        "POST",
        f"{PREFIX}/bookings/{{booking_id}}/cancel",
        Permission.BOOKING_CANCEL,
        200,
    ),
    Action(
        "check-in quote",
        "GET",
        f"{PREFIX}/bookings/{{booking_id}}/check-in",
        Permission.BOOKING_CHECKIN,
        200,
    ),
    Action(
        "check in",
        "POST",
        f"{PREFIX}/bookings/{{booking_id}}/check-in",
        Permission.BOOKING_CHECKIN,
        200,
        body=_check_in_body,
    ),
    Action(
        "check out",
        "POST",
        f"{PREFIX}/bookings/{{booking_id}}/check-out",
        Permission.BOOKING_CHECKOUT,
        200,
        prepare=_guest_is_checked_in,
    ),
]
CALLERS: list[Role | None] = [Role.OWNER, Role.MANAGER, Role.FRONT_DESK, Role.VIEWER, None]


@dataclass
class World:
    prop: Property
    callers: dict[Role, User]  # one member per role
    target: User  # a Viewer, the {user_id} the member routes act on
    invitation: Invitation  # open, for a Viewer: the {invitation_id}
    cabin: Cabin  # the {cabin_id}; no bookings, so archiving it gives 204
    guest: Guest  # the {guest_id}
    booking: Booking  # the {booking_id}: unconfirmed, on booked_cabin, starts today
    outsider: User  # owns other_prop, not a member of prop
    other_prop: Property
    other_viewer: Membership  # for the cross-tenant tests
    other_invitation: Invitation
    other_cabin: Cabin  # active
    other_archived_cabin: Cabin  # for restore: on an active cabin it changes nothing
    other_guest: Guest
    other_booking: Booking  # unconfirmed

    def url(self, action: Action, prop: Property | None = None) -> str:
        return action.path.format(
            property_id=(prop or self.prop).id,
            user_id=self.target.id,
            invitation_id=self.invitation.id,
            cabin_id=self.cabin.id,
            guest_id=self.guest.id,
            booking_id=self.booking.id,
        )


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    owner = await make_user(db_session, "owner@example.com")
    prop = await make_property(db_session, owner)
    callers = {Role.OWNER: owner}
    for role in (Role.MANAGER, Role.FRONT_DESK, Role.VIEWER):
        callers[role] = await make_user(db_session, f"{role.value}@example.com")
        await add_member(db_session, prop, callers[role], role)
    target = await make_user(db_session, "target@example.com")
    await add_member(db_session, prop, target, Role.VIEWER)
    invitation = await make_invitation(db_session, prop, "invited@example.com")
    cabin = await make_cabin(db_session, prop)
    guest = await make_guest(db_session, prop)
    # Its own cabin, so "archive cabin" on `cabin` isn't refused for it.
    # Starts today, so it can be checked in; two nights, so a test that runs
    # over midnight still passes.
    booked_cabin = await make_cabin(db_session, prop, "Booked Cabin")
    start = today_in(prop.timezone)
    booking = await make_booking(
        db_session, booked_cabin, guest, check_in=start, check_out=start + timedelta(days=2)
    )

    outsider = await make_user(db_session, "outsider@example.com")
    other_prop = await make_property(db_session, outsider, "Other Hotel")
    other_viewer_user = await make_user(db_session, "other-viewer@example.com")
    other_viewer = await add_member(db_session, other_prop, other_viewer_user, Role.VIEWER)
    other_invitation = await make_invitation(db_session, other_prop, "other-invited@example.com")
    other_cabin = await make_cabin(db_session, other_prop, "Other Cabin")
    other_archived_cabin = await make_cabin(db_session, other_prop, "Other Archived")
    other_archived_cabin.archived_at = datetime.now(UTC)
    other_guest = await make_guest(db_session, other_prop, "Other Guest")
    other_booking = await make_booking(
        db_session, other_cabin, other_guest, check_in=start, check_out=start + timedelta(days=2)
    )

    await db_session.commit()  # releases the savepoint; the test still rolls back
    return World(
        prop=prop,
        callers=callers,
        target=target,
        invitation=invitation,
        cabin=cabin,
        guest=guest,
        booking=booking,
        outsider=outsider,
        other_prop=other_prop,
        other_viewer=other_viewer,
        other_invitation=other_invitation,
        other_cabin=other_cabin,
        other_archived_cabin=other_archived_cabin,
        other_guest=other_guest,
        other_booking=other_booking,
    )


def _expected(action: Action, caller: Role | None) -> int:
    if caller is None:
        return 404
    if action.permission in ROLE_PERMISSIONS[caller]:
        return action.ok
    return 403


@pytest.mark.parametrize("caller", CALLERS, ids=lambda c: c.value if c else "outsider")
@pytest.mark.parametrize("action", ACTIONS, ids=lambda a: a.name)
async def test_permission_matrix(
    client: AsyncClient,
    db_session: AsyncSession,
    world: World,
    action: Action,
    caller: Role | None,
) -> None:
    user = world.outsider if caller is None else world.callers[caller]
    expected = _expected(action, caller)
    if action.prepare:
        action.prepare(world)
        await db_session.commit()

    json = action.body(world) if action.body else action.json
    params = action.query(world) if action.query else None
    response = await client.request(
        action.method, world.url(action), json=json, params=params, headers=auth_headers(user)
    )

    assert response.status_code == expected, response.text
    # The right reason, not just the right number: a role rule (e.g.
    # ROLE_NOT_ASSIGNABLE) must not pass for a missing permission.
    if expected == 404:
        assert response.json()["error"]["code"] == "PROPERTY_NOT_FOUND"
    elif expected == 403:
        assert response.json()["error"]["code"] == "PERMISSION_DENIED"


# --- route coverage ---


_HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


def test_every_property_route_has_a_matrix_row() -> None:
    # Read from the OpenAPI schema, not app.routes: since FastAPI 0.16x,
    # app.routes holds a private wrapper per included router instead of the
    # routes themselves. The schema is public and built from the same routes.
    # Caveat: a route with include_in_schema=False would be missed here, so
    # don't use that flag on property routes.
    paths = create_app().openapi()["paths"]
    routes = {
        (method.upper(), path)
        for path, operations in paths.items()
        if path.startswith(PREFIX)
        for method in operations
        if method in _HTTP_METHODS
    }
    rows = [(a.method, a.path) for a in ACTIONS]

    assert len(rows) == len(set(rows)), "duplicate rows in ACTIONS"
    assert set(rows) == routes


# --- cross-tenant ids ---
# A Manager of `prop` uses prop's URL with ids that belong to other_prop.


async def test_cannot_change_another_propertys_member(
    client: AsyncClient, db_session: AsyncSession, world: World
) -> None:
    response = await client.patch(
        f"/api/v1/properties/{world.prop.id}/members/{world.other_viewer.user_id}",
        json={"role": "front_desk"},
        headers=auth_headers(world.callers[Role.MANAGER]),
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "MEMBER_NOT_FOUND"
    role = await db_session.scalar(
        select(Membership.role).where(Membership.id == world.other_viewer.id)
    )
    assert role == Role.VIEWER


async def test_cannot_remove_another_propertys_member(
    client: AsyncClient, db_session: AsyncSession, world: World
) -> None:
    response = await client.delete(
        f"/api/v1/properties/{world.prop.id}/members/{world.other_viewer.user_id}",
        headers=auth_headers(world.callers[Role.MANAGER]),
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "MEMBER_NOT_FOUND"
    still_there = await db_session.scalar(
        select(Membership.id).where(Membership.id == world.other_viewer.id)
    )
    assert still_there is not None


async def test_cannot_revoke_another_propertys_invitation(
    client: AsyncClient, db_session: AsyncSession, world: World
) -> None:
    response = await client.delete(
        f"/api/v1/properties/{world.prop.id}/invitations/{world.other_invitation.id}",
        headers=auth_headers(world.callers[Role.MANAGER]),
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "INVITATION_NOT_FOUND"
    revoked_at = await db_session.scalar(
        select(Invitation.revoked_at).where(Invitation.id == world.other_invitation.id)
    )
    assert revoked_at is None


@pytest.mark.parametrize(
    ("method", "json"),
    [
        ("GET", None),
        ("PATCH", {"name": "Hacked"}),
        ("DELETE", None),  # archive
    ],
    ids=["get", "update", "archive"],
)
async def test_cannot_reach_another_propertys_cabin(
    client: AsyncClient,
    db_session: AsyncSession,
    world: World,
    method: str,
    json: dict[str, Any] | None,
) -> None:
    response = await client.request(
        method,
        f"/api/v1/properties/{world.prop.id}/cabins/{world.other_cabin.id}",
        json=json,
        headers=auth_headers(world.callers[Role.MANAGER]),
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "CABIN_NOT_FOUND"
    name, archived_at = (
        await db_session.execute(
            select(Cabin.name, Cabin.archived_at).where(Cabin.id == world.other_cabin.id)
        )
    ).one()
    assert name == "Other Cabin"
    assert archived_at is None


async def test_cannot_restore_another_propertys_cabin(
    client: AsyncClient, db_session: AsyncSession, world: World
) -> None:
    # An archived cabin: restoring an active one changes nothing, so the
    # check below would pass even if the restore went through.
    response = await client.post(
        f"/api/v1/properties/{world.prop.id}/cabins/{world.other_archived_cabin.id}/restore",
        headers=auth_headers(world.callers[Role.MANAGER]),
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "CABIN_NOT_FOUND"
    archived_at = await db_session.scalar(
        select(Cabin.archived_at).where(Cabin.id == world.other_archived_cabin.id)
    )
    assert archived_at is not None


@pytest.mark.parametrize(
    ("method", "json"),
    [("GET", None), ("PATCH", {"full_name": "Hacked"})],
    ids=["get", "update"],
)
async def test_cannot_reach_another_propertys_guest(
    client: AsyncClient,
    db_session: AsyncSession,
    world: World,
    method: str,
    json: dict[str, Any] | None,
) -> None:
    response = await client.request(
        method,
        f"/api/v1/properties/{world.prop.id}/guests/{world.other_guest.id}",
        json=json,
        headers=auth_headers(world.callers[Role.MANAGER]),
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "GUEST_NOT_FOUND"
    name = await db_session.scalar(select(Guest.full_name).where(Guest.id == world.other_guest.id))
    assert name == "Other Guest"


async def test_lists_never_show_another_propertys_rows(client: AsyncClient, world: World) -> None:
    headers = auth_headers(world.callers[Role.MANAGER])
    base = f"/api/v1/properties/{world.prop.id}"

    cabins = (await client.get(f"{base}/cabins", params={"status": "all"}, headers=headers)).json()
    guests = (await client.get(f"{base}/guests", headers=headers)).json()
    bookings = (await client.get(f"{base}/bookings", headers=headers)).json()

    # Sorted by name: "Booked Cabin", then "Cabin 1".
    assert [c["id"] for c in cabins["items"]] == [world.booking.cabin_id, world.cabin.id]
    assert cabins["total"] == 2
    assert [g["id"] for g in guests["items"]] == [world.guest.id]
    assert guests["total"] == 1
    assert [b["id"] for b in bookings["items"]] == [world.booking.id]
    assert bookings["total"] == 1


@pytest.mark.parametrize("by", ["cabin_id", "guest_id"])
async def test_filtering_bookings_by_another_propertys_id_gives_an_empty_page(
    client: AsyncClient, world: World, by: str
) -> None:
    other_id = world.other_cabin.id if by == "cabin_id" else world.other_guest.id

    response = await client.get(
        f"/api/v1/properties/{world.prop.id}/bookings",
        params={by: other_id},
        headers=auth_headers(world.callers[Role.MANAGER]),
    )

    assert response.status_code == 200
    assert response.json()["items"] == []
    assert response.json()["total"] == 0


@pytest.mark.parametrize(("method", "suffix"), [("GET", ""), ("POST", "/cancel")])
async def test_cannot_reach_another_propertys_booking(
    client: AsyncClient, db_session: AsyncSession, world: World, method: str, suffix: str
) -> None:
    response = await client.request(
        method,
        f"/api/v1/properties/{world.prop.id}/bookings/{world.other_booking.id}{suffix}",
        headers=auth_headers(world.callers[Role.MANAGER]),
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "BOOKING_NOT_FOUND"
    status = await db_session.scalar(
        select(Booking.status).where(Booking.id == world.other_booking.id)
    )
    assert status == BookingStatus.UNCONFIRMED
