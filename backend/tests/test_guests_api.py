"""Guest routes through HTTP. The service tests cover the rules; these check the
wiring: status codes, JSON shapes, error bodies and query parameters. Who may
call which route is the permission matrix's job."""

from dataclasses import dataclass
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Property, User
from tests.factories import auth_headers, make_property, make_user


@dataclass
class World:
    prop: Property
    owner: User

    @property
    def url(self) -> str:
        return f"/api/v1/properties/{self.prop.id}/guests"


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    owner = await make_user(db_session, "owner@example.com")
    prop = await make_property(db_session, owner)
    await db_session.commit()  # releases the savepoint; the test still rolls back
    return World(prop=prop, owner=owner)


def _error(response: Any) -> str:
    code: str = response.json()["error"]["code"]
    return code


async def test_create_and_search(client: AsyncClient, world: World) -> None:
    # The guide's /docs walk-through, without the % search (step 5).
    h = auth_headers(world.owner)
    for name in ("Walk-in One", "Walk-in Two"):
        no_email = await client.post(world.url, json={"full_name": name}, headers=h)
        assert no_email.status_code == 201, no_email.text
        assert no_email.json()["email"] is None

    first = await client.post(
        world.url, json={"full_name": "Ann Lee", "email": "Ann@x.com"}, headers=h
    )
    assert first.status_code == 201
    assert first.json()["email"] == "ann@x.com"
    second = await client.post(
        world.url, json={"full_name": "Ann Again", "email": "ann@x.com"}, headers=h
    )
    assert second.status_code == 409
    assert _error(second) == "GUEST_EMAIL_TAKEN"

    found = (await client.get(world.url, params={"q": "ann"}, headers=h)).json()
    assert [g["full_name"] for g in found["items"]] == ["Ann Lee"]
    assert found["total"] == 1


async def test_edit_to_a_taken_email_is_409(client: AsyncClient, world: World) -> None:
    h = auth_headers(world.owner)
    await client.post(world.url, json={"full_name": "Ann", "email": "ann@x.com"}, headers=h)
    bob = (await client.post(world.url, json={"full_name": "Bob"}, headers=h)).json()

    response = await client.patch(
        f"{world.url}/{bob['id']}", json={"email": "ANN@x.com"}, headers=h
    )

    assert response.status_code == 409
    assert _error(response) == "GUEST_EMAIL_TAKEN"


@pytest.mark.parametrize("cleared", [None, "   "], ids=["null", "blank"])
async def test_clearing_the_phone_saves_null(
    client: AsyncClient, world: World, cleared: str | None
) -> None:
    h = auth_headers(world.owner)
    guest = (
        await client.post(world.url, json={"full_name": "Bob", "phone": "+1 555"}, headers=h)
    ).json()
    url = f"{world.url}/{guest['id']}"

    response = await client.patch(url, json={"phone": cleared}, headers=h)

    assert response.status_code == 200
    assert response.json()["phone"] is None
    assert (await client.get(url, headers=h)).json()["phone"] is None


@pytest.mark.parametrize(
    "body",
    [
        {"full_name": None},
        {"full_name": "   "},
        {"email": "not-an-email"},
        {"phone": 123},  # not a string: 422, not a crash in the blank check
        {"phone": "1" * 51},
        {"notes": "x" * 2001},
        {"colour": "red"},  # unknown field
    ],
    ids=[
        "null name",
        "blank name",
        "bad email",
        "phone number",
        "long phone",
        "long notes",
        "unknown",
    ],
)
async def test_invalid_patch_is_422(
    client: AsyncClient, world: World, body: dict[str, Any]
) -> None:
    h = auth_headers(world.owner)
    guest = (await client.post(world.url, json={"full_name": "Bob"}, headers=h)).json()

    response = await client.patch(f"{world.url}/{guest['id']}", json=body, headers=h)

    assert response.status_code == 422, response.text
    assert _error(response) == "VALIDATION_ERROR"


@pytest.mark.parametrize(
    "params",
    [{"q": "x" * 101}, {"sort": "hack"}, {"query": "ann"}],
    ids=["q too long", "unknown sort", "misspelled param"],
)
async def test_invalid_list_params_are_422(
    client: AsyncClient, world: World, params: dict[str, str]
) -> None:
    response = await client.get(world.url, params=params, headers=auth_headers(world.owner))
    assert response.status_code == 422, response.text
    assert _error(response) == "VALIDATION_ERROR"


async def test_unknown_guest_is_404(client: AsyncClient, world: World) -> None:
    response = await client.get(f"{world.url}/999999", headers=auth_headers(world.owner))
    assert response.status_code == 404
    assert _error(response) == "GUEST_NOT_FOUND"
