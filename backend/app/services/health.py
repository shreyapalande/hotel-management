import asyncio
import logging

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)


async def database_is_up(session: AsyncSession, timeout_seconds: float = 5.0) -> bool:
    """Run SELECT 1; a hanging database counts as down after timeout_seconds.

    The call can take longer than timeout_seconds: after the timeout fires,
    cleaning up the cancelled query adds time (measured: about 2 s extra).
    """
    try:
        async with asyncio.timeout(timeout_seconds):
            await session.execute(text("SELECT 1"))
    except Exception as exc:
        # Any failure means "not ready". Log only the exception type: driver
        # messages can contain the host or user name.
        logger.warning("Database health check failed: %s", type(exc).__name__)
        return False
    return True
