import asyncio
from logging.config import fileConfig

from sqlalchemy.engine import Connection

from alembic import context
from app.config import get_settings
from app.db import make_engine
from app.models import Base

# The Alembic Config object, for access to the values in alembic.ini.
config = context.config

# Set up loggers from alembic.ini.
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# app.models imports every model, so autogenerate sees all tables.
target_metadata = Base.metadata

# The URL comes from settings (DATABASE_URL), never from alembic.ini,
# so the password stays out of committed files. Never log or print it.
DATABASE_URL = str(get_settings().database_url)


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode: emit SQL to stdout, no connection."""
    context.configure(
        url=DATABASE_URL,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata)

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """Run migrations in 'online' mode against the database."""
    engine = make_engine(DATABASE_URL)
    try:
        async with engine.connect() as connection:
            await connection.run_sync(do_run_migrations)
    finally:
        await engine.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
