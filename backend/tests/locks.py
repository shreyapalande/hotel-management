"""For race tests: a third session holds a row until the racers are queued for it."""

import asyncio

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


async def wait_for_blocked(
    committing_sessions: async_sessionmaker[AsyncSession], count: int
) -> None:
    """Return once `count` connections are waiting for a lock."""
    async with asyncio.timeout(10):
        while True:
            # A new session each time: Postgres repeats the same answer within
            # one transaction.
            async with committing_sessions() as session:
                blocked = await session.scalar(
                    text(
                        "SELECT count(*) FROM pg_stat_activity"
                        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
                    )
                )
            if blocked == count:
                return
            await asyncio.sleep(0.01)
