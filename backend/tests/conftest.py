"""Test setup: a separate hotel_test database, migrated once per run, with
every test wrapped in a transaction that is rolled back at the end."""

import asyncio
import os
from collections.abc import AsyncIterator
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT_ENV_FILE = BACKEND_DIR.parent / ".env"
TEST_DB_NAME = "hotel_test"


class _DevDatabase(BaseSettings):
    # Reads DATABASE_URL the same way app settings do: env var first, then .env.
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE, extra="ignore", hide_input_in_errors=True
    )

    database_url: str


# Must happen before anything from `app` is imported, so the app's settings
# only ever see the test database and a test secret. Same server and user as
# the dev database; only the database name changes.
os.environ["DATABASE_URL"] = (
    make_url(_DevDatabase().database_url)
    .set(database=TEST_DB_NAME)
    .render_as_string(hide_password=False)
)
os.environ["JWT_SECRET"] = "test-only-secret-" + "x" * 32
# Production's value, whatever the dev .env says (the client uses https).
os.environ["COOKIE_SECURE"] = "true"

import pytest  # noqa: E402
from alembic.config import Config  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, AsyncSession  # noqa: E402

from alembic import command  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.db import get_session, make_engine  # noqa: E402
from app.main import create_app  # noqa: E402

get_settings.cache_clear()
TEST_DATABASE_URL = str(get_settings().database_url)

# Tests drop the whole schema: never let them run against another database.
# (No URL in the message: it contains the password.)
if make_url(TEST_DATABASE_URL).database != TEST_DB_NAME:
    raise RuntimeError(f"Tests must run against the {TEST_DB_NAME} database")


async def _reset_schema() -> None:
    engine = make_engine(TEST_DATABASE_URL)
    try:
        async with engine.begin() as conn:
            await conn.execute(text("DROP SCHEMA public CASCADE"))
            await conn.execute(text("CREATE SCHEMA public"))
    finally:
        await engine.dispose()


def _migrate_from_scratch() -> None:
    # Runs in a worker thread: this reset and alembic's env.py both call
    # asyncio.run(), which refuses to start inside pytest-asyncio's running loop.
    # Each asyncio.run() gets its own loop and its own engine in this thread.
    asyncio.run(_reset_schema())
    command.upgrade(Config(str(BACKEND_DIR / "alembic.ini")), "head")


@pytest.fixture(scope="session", autouse=True)
async def migrated_database() -> None:
    """Fresh schema from the current migration files, once per test run."""
    await asyncio.to_thread(_migrate_from_scratch)


@pytest.fixture(scope="session")
async def engine(migrated_database: None) -> AsyncIterator[AsyncEngine]:
    engine = make_engine(TEST_DATABASE_URL)
    yield engine
    await engine.dispose()


@pytest.fixture
async def connection(engine: AsyncEngine) -> AsyncIterator[AsyncConnection]:
    """One connection per test, inside a transaction that is always rolled back."""
    async with engine.connect() as conn:
        outer = await conn.begin()
        try:
            yield conn
        finally:
            await outer.rollback()


def _session_on(conn: AsyncConnection) -> AsyncSession:
    # create_savepoint: the session's commit() only releases a SAVEPOINT, so the
    # outer transaction (and its rollback) is untouched. expire_on_commit=False
    # matches the app's sessionmaker.
    return AsyncSession(bind=conn, join_transaction_mode="create_savepoint", expire_on_commit=False)


@pytest.fixture
async def db_session(connection: AsyncConnection) -> AsyncIterator[AsyncSession]:
    """For tests to set up and check data. Rolled back with the test."""
    async with _session_on(connection) as session:
        yield session


@pytest.fixture
async def client(connection: AsyncConnection) -> AsyncIterator[AsyncClient]:
    """HTTP client for a fresh app whose requests run in the test's transaction.

    Each request gets its own new session (as in production), on the test's
    connection. ASGITransport doesn't run the lifespan, so the app never opens
    its own database pool. https base_url: httpx only sends Secure cookies over https.
    """
    app = create_app()

    async def override_get_session() -> AsyncIterator[AsyncSession]:
        async with _session_on(connection) as session:
            yield session

    app.dependency_overrides[get_session] = override_get_session

    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as client:
        yield client
