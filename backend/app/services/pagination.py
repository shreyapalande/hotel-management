from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.pagination import PageParams


async def paginate[T](
    session: AsyncSession, stmt: Select[T], params: PageParams
) -> tuple[list[T], int]:
    # order_by(None): sorting doesn't change a count, so don't make Postgres do it.
    total = await session.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    offset = (params.page - 1) * params.page_size
    rows = await session.scalars(stmt.limit(params.page_size).offset(offset))
    # A count always returns one row; "or 0" is only for the int | None type.
    return list(rows), total or 0
