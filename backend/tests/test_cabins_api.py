"""Cabin routes through HTTP. The service tests cover the rules; these check the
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
    manager: User  # the Owner: has cabin.write

    @property
    def url(self) -> str:
        return f"/api/v1/properties/{self.prop.id}/cabins"


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    owner = await make_user(db_session, "owner@example.com")
    prop = await make_property(db_session, owner)
    await db_session.commit()  # releases the savepoint; the test still rolls back
    return World(prop=prop, manager=owner)


def _cabin(**overrides: Any) -> dict[str, Any]:
    return {"name": "Cabin 1", "max_capacity": 2, "regular_price": "200.00", **overrides}


def _error(response: Any) -> str:
    code: str = response.json()["error"]["code"]
    return code


async def test_create_edit_archive_restore(client: AsyncClient, world: World) -> None:
    # The guide's /docs walk-through, as a test.
    h = auth_headers(world.manager)
    created = await client.post(world.url, json=_cabin(discount="50.00"), headers=h)
    assert created.status_code == 201, created.text
    cabin = created.json()
    assert cabin["regular_price"] == "200.00"  # money as an exact string
    assert cabin["discount"] == "50.00"
    assert cabin["archived_at"] is None
    url = f"{world.url}/{cabin['id']}"

    # Only the price is sent; with the stored 50 discount it's invalid.
    too_cheap = await client.patch(url, json={"regular_price": "40"}, headers=h)
    assert too_cheap.status_code == 422
    assert _error(too_cheap) == "DISCOUNT_EXCEEDS_PRICE"

    archived = await client.delete(url, headers=h)
    assert archived.status_code == 204
    active = (await client.get(world.url, headers=h)).json()
    assert active["items"] == []
    assert active["total"] == 0
    in_archive = (await client.get(world.url, params={"status": "archived"}, headers=h)).json()
    assert [c["id"] for c in in_archive["items"]] == [cabin["id"]]
    still_readable = await client.get(url, headers=h)
    assert still_readable.status_code == 200
    assert still_readable.json()["archived_at"] is not None

    restored = await client.post(f"{url}/restore", headers=h)
    assert restored.status_code == 200
    assert restored.json()["archived_at"] is None


async def test_list_is_a_page(client: AsyncClient, world: World) -> None:
    h = auth_headers(world.manager)
    for n in range(1, 4):
        await client.post(world.url, json=_cabin(name=f"Cabin {n}"), headers=h)

    response = await client.get(world.url, params={"page": 2, "page_size": 2}, headers=h)

    assert response.status_code == 200
    body = response.json()
    assert [c["name"] for c in body["items"]] == ["Cabin 3"]
    assert body["total"] == 3
    assert body["page"] == 2
    assert body["page_size"] == 2


async def test_create_with_discount_above_price_is_422(client: AsyncClient, world: World) -> None:
    response = await client.post(
        world.url, json=_cabin(discount="200.01"), headers=auth_headers(world.manager)
    )
    assert response.status_code == 422
    assert _error(response) == "DISCOUNT_EXCEEDS_PRICE"


async def test_taken_name_is_409_on_create_and_rename(client: AsyncClient, world: World) -> None:
    h = auth_headers(world.manager)
    await client.post(world.url, json=_cabin(name="Cabin 1"), headers=h)
    second = (await client.post(world.url, json=_cabin(name="Cabin 2"), headers=h)).json()

    created = await client.post(world.url, json=_cabin(name="cabin 1"), headers=h)
    assert created.status_code == 409
    assert _error(created) == "CABIN_NAME_TAKEN"
    assert "archived" in created.json()["error"]["message"]

    renamed = await client.patch(f"{world.url}/{second['id']}", json={"name": "CABIN 1"}, headers=h)
    assert renamed.status_code == 409
    assert _error(renamed) == "CABIN_NAME_TAKEN"


@pytest.mark.parametrize(
    "body",
    [
        {"name": None},
        {"regular_price": None},
        {"regular_price": "12.555"},  # more decimals than the column
        {"regular_price": "100000000.00"},  # too big for NUMERIC(10, 2)
        {"max_capacity": 0},
        {"image_url": "http://example.com/a.jpg"},  # https only
        {"colour": "red"},  # unknown field
    ],
    ids=["null name", "null price", "3 decimals", "too big", "capacity 0", "http", "unknown"],
)
async def test_invalid_patch_is_422(
    client: AsyncClient, world: World, body: dict[str, Any]
) -> None:
    h = auth_headers(world.manager)
    cabin = (await client.post(world.url, json=_cabin(), headers=h)).json()

    response = await client.patch(f"{world.url}/{cabin['id']}", json=body, headers=h)

    assert response.status_code == 422, response.text
    assert _error(response) == "VALIDATION_ERROR"


async def test_null_image_url_removes_the_photo(client: AsyncClient, world: World) -> None:
    h = auth_headers(world.manager)
    cabin = (
        await client.post(world.url, json=_cabin(image_url="https://example.com/a.jpg"), headers=h)
    ).json()

    response = await client.patch(f"{world.url}/{cabin['id']}", json={"image_url": None}, headers=h)

    assert response.status_code == 200
    assert response.json()["image_url"] is None


@pytest.mark.parametrize(
    "params",
    [{"sort": "hack"}, {"pagesize": "5"}, {"page_size": "101"}, {"status": "deleted"}],
    ids=["unknown sort", "misspelled param", "page too big", "unknown status"],
)
async def test_invalid_list_params_are_422(
    client: AsyncClient, world: World, params: dict[str, str]
) -> None:
    response = await client.get(world.url, params=params, headers=auth_headers(world.manager))
    assert response.status_code == 422, response.text
    assert _error(response) == "VALIDATION_ERROR"


async def test_unknown_cabin_is_404(client: AsyncClient, world: World) -> None:
    response = await client.get(f"{world.url}/999999", headers=auth_headers(world.manager))
    assert response.status_code == 404
    assert _error(response) == "CABIN_NOT_FOUND"
