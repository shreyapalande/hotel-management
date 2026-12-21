"""Property routes through HTTP. Who may call which route, for every role, is
the permission matrix's job (step 6); these check what each route does."""

from dataclasses import dataclass

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Role
from app.core.security import create_access_token
from app.models import Membership, Property, User

URL = "/api/v1/properties"


def _auth(user: User) -> dict[str, str]:
    # A token made directly: no login round trip per test.
    return {"Authorization": f"Bearer {create_access_token(user.id)}"}


async def _user(db: AsyncSession, email: str) -> User:
    user = User(email=email, password_hash="x", full_name=email)
    db.add(user)
    await db.flush()
    return user


async def _property(db: AsyncSession, name: str, members: dict[Role, User]) -> Property:
    prop = Property(name=name)
    db.add(prop)
    await db.flush()
    for role, user in members.items():
        db.add(Membership(user_id=user.id, property_id=prop.id, role=role))
    await db.flush()
    return prop


@dataclass
class World:
    lodge: Property
    owner: User
    viewer: User
    outsider: User  # owns another property


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    owner = await _user(db_session, "owner@example.com")
    viewer = await _user(db_session, "viewer@example.com")
    outsider = await _user(db_session, "outsider@example.com")
    lodge = await _property(db_session, "Lakeside Lodge", {Role.OWNER: owner, Role.VIEWER: viewer})
    await _property(db_session, "Other Hotel", {Role.OWNER: outsider})
    await db_session.commit()  # releases the savepoint; the test still rolls back
    return World(lodge=lodge, owner=owner, viewer=viewer, outsider=outsider)


# --- GET /properties ---


async def test_list_shows_only_my_properties_with_my_role_sorted(
    client: AsyncClient, db_session: AsyncSession, world: World
) -> None:
    # The viewer is also Manager of a second property, named to sort first.
    await _property(db_session, "Alpine Cabins", {Role.MANAGER: world.viewer})
    await db_session.commit()

    response = await client.get(URL, headers=_auth(world.viewer))

    assert response.status_code == 200
    assert [(p["name"], p["role"]) for p in response.json()] == [
        ("Alpine Cabins", "manager"),
        ("Lakeside Lodge", "viewer"),
    ]  # "Other Hotel" (the outsider's) is not listed


async def test_list_is_empty_without_memberships(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    loner = await _user(db_session, "loner@example.com")
    await db_session.commit()

    response = await client.get(URL, headers=_auth(loner))

    assert response.status_code == 200
    assert response.json() == []


async def test_list_needs_login(client: AsyncClient) -> None:
    response = await client.get(URL)
    assert response.status_code == 401


# --- POST /properties ---


async def test_create_makes_me_owner_with_default_settings(
    client: AsyncClient, world: World
) -> None:
    response = await client.post(
        URL,
        json={"name": "  Forest Cabins  ", "timezone": "Europe/Berlin"},
        headers=_auth(world.viewer),
    )

    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Forest Cabins"
    assert body["timezone"] == "Europe/Berlin"
    assert body["min_nights"] == 1
    assert body["max_nights"] == 30
    assert body["max_guests_per_booking"] == 4
    assert body["breakfast_price"] == "0.00"  # Decimal goes out as a string

    me = await client.get(f"{URL}/{body['id']}/me", headers=_auth(world.viewer))
    assert me.json()["role"] == "owner"


async def test_create_rejects_unknown_timezone(client: AsyncClient, world: World) -> None:
    response = await client.post(
        URL, json={"name": "Moon Base", "timezone": "Mars/Base"}, headers=_auth(world.owner)
    )

    assert response.status_code == 422
    assert "timezone" in response.json()["error"]["fields"]


# --- GET /properties/{property_id} ---


async def test_get_property(client: AsyncClient, world: World) -> None:
    response = await client.get(f"{URL}/{world.lodge.id}", headers=_auth(world.viewer))

    assert response.status_code == 200
    assert response.json()["name"] == "Lakeside Lodge"


async def test_not_member_and_missing_property_get_the_same_404(
    client: AsyncClient, world: World
) -> None:
    not_yours = await client.get(f"{URL}/{world.lodge.id}", headers=_auth(world.outsider))
    missing = await client.get(f"{URL}/999999", headers=_auth(world.outsider))

    assert not_yours.status_code == missing.status_code == 404
    assert not_yours.json() == missing.json()
    assert not_yours.json()["error"]["code"] == "PROPERTY_NOT_FOUND"


# --- PATCH /properties/{property_id} ---


async def test_patch_changes_only_the_fields_sent(client: AsyncClient, world: World) -> None:
    response = await client.patch(
        f"{URL}/{world.lodge.id}",
        json={"max_nights": 14, "breakfast_price": "12.50"},
        headers=_auth(world.owner),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["max_nights"] == 14
    assert body["breakfast_price"] == "12.50"
    assert body["min_nights"] == 1  # not sent, unchanged
    assert body["max_guests_per_booking"] == 4


async def test_patch_checks_nights_against_stored_values(client: AsyncClient, world: World) -> None:
    await client.patch(
        f"{URL}/{world.lodge.id}", json={"min_nights": 3}, headers=_auth(world.owner)
    )

    # Only max_nights sent: valid alone, but below the stored min_nights.
    response = await client.patch(
        f"{URL}/{world.lodge.id}", json={"max_nights": 2}, headers=_auth(world.owner)
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "INVALID_NIGHTS_RANGE"
    stored = await client.get(f"{URL}/{world.lodge.id}", headers=_auth(world.owner))
    assert stored.json()["max_nights"] == 30  # the failed change was rolled back


async def test_patch_rejects_explicit_null(client: AsyncClient, world: World) -> None:
    response = await client.patch(
        f"{URL}/{world.lodge.id}", json={"max_nights": None}, headers=_auth(world.owner)
    )

    assert response.status_code == 422
    assert "max_nights" in response.json()["error"]["fields"]


async def test_viewer_cannot_patch(client: AsyncClient, world: World) -> None:
    response = await client.patch(
        f"{URL}/{world.lodge.id}", json={"max_nights": 10}, headers=_auth(world.viewer)
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "PERMISSION_DENIED"


# --- GET /properties/{property_id}/me ---


async def test_me_as_owner(client: AsyncClient, world: World) -> None:
    response = await client.get(f"{URL}/{world.lodge.id}/me", headers=_auth(world.owner))

    assert response.status_code == 200
    body = response.json()
    assert body["role"] == "owner"
    assert "ownership.transfer" in body["permissions"]
    assert body["permissions"] == sorted(body["permissions"])
    assert body["assignable_roles"] == ["manager", "front_desk", "viewer"]


async def test_me_as_viewer(client: AsyncClient, world: World) -> None:
    response = await client.get(f"{URL}/{world.lodge.id}/me", headers=_auth(world.viewer))

    assert response.json() == {
        "role": "viewer",
        "permissions": ["booking.read", "cabin.read", "guest.read", "property.read"],
        "assignable_roles": [],
    }
