from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError

from app.api import (
    auth,
    bookings,
    cabins,
    guests,
    health,
    invitations,
    members,
    properties,
    users,
)
from app.config import get_settings
from app.core.errors import (
    AppError,
    app_error_handler,
    unexpected_error_handler,
    validation_error_handler,
)
from app.db import make_engine, make_sessionmaker


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    engine = make_engine(str(settings.database_url))
    app.state.sessionmaker = make_sessionmaker(engine)
    try:
        yield
    finally:
        await engine.dispose()


def create_app() -> FastAPI:
    app = FastAPI(title="Hotel management system", lifespan=lifespan)
    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(Exception, unexpected_error_handler)

    # Every route lives under /api: the Vite dev proxy forwards /api to this
    # app, so the browser sees one origin and no CORS is needed.
    # Health checks are infrastructure, outside the versioned API.
    app.include_router(health.router, prefix="/api")
    # auth's refresh cookie path (/api/v1/auth) depends on this prefix.
    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(users.router, prefix="/api/v1")
    app.include_router(properties.router, prefix="/api/v1")
    app.include_router(members.router, prefix="/api/v1")
    app.include_router(cabins.router, prefix="/api/v1")
    app.include_router(guests.router, prefix="/api/v1")
    app.include_router(bookings.router, prefix="/api/v1")
    app.include_router(bookings.property_router, prefix="/api/v1")
    app.include_router(invitations.property_router, prefix="/api/v1")
    app.include_router(invitations.router, prefix="/api/v1")

    return app


app = create_app()
