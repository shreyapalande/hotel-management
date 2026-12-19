from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api import health
from app.config import get_settings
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

    # Every route lives under /api: the Vite dev proxy forwards /api to this
    # app, so the browser sees one origin and no CORS is needed.
    app.include_router(health.router, prefix="/api")

    return app


app = create_app()
