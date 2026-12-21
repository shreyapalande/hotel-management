"""Member and invitation routes through HTTP. The service tests cover every
rule; these check the wiring: status codes, JSON shapes and error bodies.
Who may call which route is the permission matrix's job (step 6)."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Role
from app.core.security import create_access_token
from app.models import Invitation, Membership, Property, User


def _auth(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id)}"}


async def _user(db: AsyncSession, email: str, full_name: str) -> User:
    user = User(email=email, password_hash="x", full_name=full_name)
    db.add(user)
    await db.flush()
    return user


@dataclass
class World:
    lodge: Property
    alice: User  # Owner of the lodge
    bob: User  # not a member yet
    carol: User  # Viewer of the lodge
    dave: User  # Viewer of another property

    @property
    def members_url(self) -> str:
        return f"/api/v1/properties/{self.lodge.id}/members"

    @property
    def invitations_url(self) -> str:
        return f"/api/v1/properties/{self.lodge.id}/invitations"


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    lodge = Property(name="Lakeside Lodge")
    other = Property(name="Other Hotel")
    db_session.add_all([lodge, other])
    await db_session.flush()
    alice = await _user(db_session, "alice@example.com", "Alice")
    bob = await _user(db_session, "bob@example.com", "Bob")
    carol = await _user(db_session, "carol@example.com", "Carol")
    dave = await _user(db_session, "dave@example.com", "Dave")
    db_session.add_all(
        [
            Membership(user_id=alice.id, property_id=lodge.id, role=Role.OWNER),
            Membership(user_id=carol.id, property_id=lodge.id, role=Role.VIEWER),
            Membership(user_id=dave.id, property_id=other.id, role=Role.VIEWER),
        ]
    )
    await db_session.commit()
    return World(lodge=lodge, alice=alice, bob=bob, carol=carol, dave=dave)


async def _invite(client: AsyncClient, world: World, email: str, role: str = "viewer") -> str:
    response = await client.post(
        world.invitations_url, json={"email": email, "role": role}, headers=_auth(world.alice)
    )
    assert response.status_code == 201, response.text
    token: str = response.json()["token"]
    return token


# --- the guide's step 5 check ---


async def test_invite_preview_accept_flow(client: AsyncClient, world: World) -> None:
    old_token = await _invite(client, world, "bob@example.com")

    preview = await client.post(
        "/api/v1/invitations/preview", json={"token": old_token}, headers=_auth(world.bob)
    )
    assert preview.status_code == 200
    assert preview.json()["property_name"] == "Lakeside Lodge"
    assert preview.json()["role"] == "viewer"
    assert preview.json()["email"] == "bob@example.com"

    # Re-invite: the old link stops working, the new one works.
    new_token = await _invite(client, world, "bob@example.com")
    stale = await client.post(
        "/api/v1/invitations/accept", json={"token": old_token}, headers=_auth(world.bob)
    )
    assert stale.status_code == 404
    assert stale.json()["error"]["code"] == "INVITATION_NOT_FOUND"

    accepted = await client.post(
        "/api/v1/invitations/accept", json={"token": new_token}, headers=_auth(world.bob)
    )
    assert accepted.status_code == 200
    assert accepted.json() == {"property_id": world.lodge.id, "role": "viewer"}

    mine = await client.get("/api/v1/properties", headers=_auth(world.bob))
    assert [(p["name"], p["role"]) for p in mine.json()] == [("Lakeside Lodge", "viewer")]

    # Now a Viewer: can't invite.
    forbidden = await client.post(
        world.invitations_url,
        json={"email": "eve@example.com", "role": "viewer"},
        headers=_auth(world.bob),
    )
    assert forbidden.status_code == 403
    assert forbidden.json()["error"]["code"] == "PERMISSION_DENIED"


# --- invitations ---


async def test_inviting_as_owner_is_403(client: AsyncClient, world: World) -> None:
    response = await client.post(
        world.invitations_url,
        json={"email": "bob@example.com", "role": "owner"},
        headers=_auth(world.alice),
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ROLE_NOT_ASSIGNABLE"


async def test_inviting_a_member_is_409(client: AsyncClient, world: World) -> None:
    response = await client.post(
        world.invitations_url,
        json={"email": "Carol@Example.com", "role": "viewer"},
        headers=_auth(world.alice),
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "ALREADY_MEMBER"


async def test_token_only_in_create_response(client: AsyncClient, world: World) -> None:
    await _invite(client, world, "bob@example.com")

    listed = await client.get(world.invitations_url, headers=_auth(world.alice))

    assert listed.status_code == 200
    [item] = listed.json()
    assert item["email"] == "bob@example.com"
    assert "token" not in item
    assert "token_hash" not in item


async def test_revoke_removes_from_open_list(client: AsyncClient, world: World) -> None:
    await _invite(client, world, "bob@example.com")
    [item] = (await client.get(world.invitations_url, headers=_auth(world.alice))).json()

    response = await client.delete(
        f"{world.invitations_url}/{item['id']}", headers=_auth(world.alice)
    )

    assert response.status_code == 204
    assert (await client.get(world.invitations_url, headers=_auth(world.alice))).json() == []


async def test_accept_errors_are_reported(
    client: AsyncClient, db_session: AsyncSession, world: World
) -> None:
    accept = "/api/v1/invitations/accept"
    token = await _invite(client, world, "bob@example.com")

    wrong_account = await client.post(accept, json={"token": token}, headers=_auth(world.dave))
    assert wrong_account.status_code == 403
    assert wrong_account.json()["error"]["code"] == "INVITATION_EMAIL_MISMATCH"

    unknown = await client.post(accept, json={"token": "nope"}, headers=_auth(world.bob))
    assert unknown.status_code == 404

    await db_session.execute(
        update(Invitation).values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    await db_session.commit()
    expired = await client.post(accept, json={"token": token}, headers=_auth(world.bob))
    assert expired.status_code == 410
    assert expired.json()["error"]["code"] == "INVITATION_EXPIRED"


async def test_accept_twice_is_409(client: AsyncClient, world: World) -> None:
    accept = "/api/v1/invitations/accept"
    token = await _invite(client, world, "bob@example.com")
    await client.post(accept, json={"token": token}, headers=_auth(world.bob))

    again = await client.post(accept, json={"token": token}, headers=_auth(world.bob))

    assert again.status_code == 409
    assert again.json()["error"]["code"] == "INVITATION_USED"


async def test_invitee_routes_need_login_and_a_sane_token(
    client: AsyncClient, world: World
) -> None:
    no_login = await client.post("/api/v1/invitations/accept", json={"token": "x"})
    assert no_login.status_code == 401

    too_long = await client.post(
        "/api/v1/invitations/preview", json={"token": "x" * 101}, headers=_auth(world.bob)
    )
    assert too_long.status_code == 422


# --- members ---


async def test_list_members(client: AsyncClient, world: World) -> None:
    response = await client.get(world.members_url, headers=_auth(world.carol))

    assert response.status_code == 200
    assert [(m["full_name"], m["email"], m["role"]) for m in response.json()] == [
        ("Alice", "alice@example.com", "owner"),
        ("Carol", "carol@example.com", "viewer"),
    ]


async def test_change_role_and_remove(client: AsyncClient, world: World) -> None:
    url = f"{world.members_url}/{world.carol.id}"

    changed = await client.patch(url, json={"role": "front_desk"}, headers=_auth(world.alice))
    assert changed.status_code == 200
    assert changed.json()["role"] == "front_desk"
    assert changed.json()["user_id"] == world.carol.id

    removed = await client.delete(url, headers=_auth(world.alice))
    assert removed.status_code == 204
    # Carol is no longer a member: the property itself is now a 404 for her.
    gone = await client.get(f"/api/v1/properties/{world.lodge.id}", headers=_auth(world.carol))
    assert gone.status_code == 404


async def test_member_of_another_property_is_404(client: AsyncClient, world: World) -> None:
    response = await client.patch(
        f"{world.members_url}/{world.dave.id}",
        json={"role": "front_desk"},
        headers=_auth(world.alice),
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "MEMBER_NOT_FOUND"


async def test_removing_yourself_is_reported(client: AsyncClient, world: World) -> None:
    # Alice is the Owner too; the self rule is checked first.
    response = await client.delete(
        f"{world.members_url}/{world.alice.id}", headers=_auth(world.alice)
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "CANNOT_REMOVE_SELF"
