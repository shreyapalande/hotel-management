"""Each test's changes are rolled back, even after commit().

The two tests are a pair: in file order the second one proves the first one's
committed row is gone. Both must pass in either order.
"""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User


async def _user_count(session: AsyncSession) -> int | None:
    return await session.scalar(select(func.count()).select_from(User))


async def test_committed_user_is_visible_in_the_same_test(db_session: AsyncSession) -> None:
    db_session.add(
        User(
            email="isolation@example.com",
            password_hash="not-a-real-hash",
            full_name="Isolation Check",
        )
    )
    await db_session.commit()

    assert await _user_count(db_session) == 1


async def test_users_table_is_empty(db_session: AsyncSession) -> None:
    assert await _user_count(db_session) == 0
