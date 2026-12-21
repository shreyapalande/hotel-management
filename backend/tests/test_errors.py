from httpx import ASGITransport, AsyncClient

from app.core.errors import AppError
from app.main import create_app


class TeapotError(AppError):
    status_code = 418
    code = "TEAPOT"
    message = "Default teapot message"


async def _get_error(message: str | None) -> tuple[int, object]:
    app = create_app()

    @app.get("/api/boom")
    async def boom() -> None:
        raise TeapotError(message)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as client:
        response = await client.get("/api/boom")
    return response.status_code, response.json()


async def test_app_error_uses_our_error_format() -> None:
    status_code, body = await _get_error(None)

    assert status_code == 418
    assert body == {"error": {"code": "TEAPOT", "message": "Default teapot message"}}


async def test_app_error_message_can_be_overridden() -> None:
    status_code, body = await _get_error("Custom message")

    assert status_code == 418
    assert body == {"error": {"code": "TEAPOT", "message": "Custom message"}}
