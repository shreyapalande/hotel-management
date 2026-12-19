from fastapi import APIRouter, status
from fastapi.responses import JSONResponse

from app.db import SessionDep
from app.services.health import database_is_up

router = APIRouter(tags=["health"])


@router.get("/health")
async def health() -> dict[str, str]:
    """Liveness: the app is running. Never touches the database."""
    return {"status": "ok"}


@router.get("/health/ready")
async def ready(session: SessionDep) -> JSONResponse:
    """Readiness: the app can reach the database."""
    if await database_is_up(session):
        return JSONResponse({"status": "ok"})
    return JSONResponse(
        {"error": {"code": "DATABASE_UNAVAILABLE", "message": "Database is not reachable"}},
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
    )
