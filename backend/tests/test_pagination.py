"""paginate() on its own, against real rows: the page slice and the total."""

from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Cabin, Property
from app.schemas.pagination import PageParams
from app.services.pagination import paginate
from tests.factories import make_cabin, make_property, make_user


async def _five_cabins(db: AsyncSession) -> Property:
    prop = await make_property(db, await make_user(db, "owner@example.com"))
    for n in range(1, 6):
        await make_cabin(db, prop, f"Cabin {n}")
    return prop


def _by_name(prop: Property) -> Select[Cabin]:
    return select(Cabin).where(Cabin.property_id == prop.id).order_by(Cabin.name, Cabin.id)


async def test_middle_page_holds_its_slice_and_the_full_total(db_session: AsyncSession) -> None:
    prop = await _five_cabins(db_session)

    rows, total = await paginate(db_session, _by_name(prop), PageParams(page=2, page_size=2))

    assert [c.name for c in rows] == ["Cabin 3", "Cabin 4"]
    assert total == 5  # every match, not just this page


async def test_page_past_the_end_is_empty_with_the_real_total(db_session: AsyncSession) -> None:
    prop = await _five_cabins(db_session)

    rows, total = await paginate(db_session, _by_name(prop), PageParams(page=9, page_size=2))

    assert rows == []
    assert total == 5
