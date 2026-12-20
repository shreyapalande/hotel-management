"""Application errors, and the handler that turns them into our JSON error format:
{"error": {"code": "UPPER_SNAKE", "message": "..."}}."""

from fastapi import Request
from fastapi.responses import JSONResponse


class AppError(Exception):
    """Base for errors reported to the client.

    Subclasses set status_code, code (UPPER_SNAKE) and a default message.
    Services raise them; the handler registered in main.py builds the response.
    """

    status_code: int = 400
    code: str = "BAD_REQUEST"
    message: str = "Bad request"

    def __init__(self, message: str | None = None) -> None:
        if message is not None:
            self.message = message
        super().__init__(self.message)


async def app_error_handler(request: Request, exc: Exception) -> JSONResponse:
    # Typed as Exception because that's what Starlette's handler type expects;
    # it is only registered for AppError.
    assert isinstance(exc, AppError)
    return JSONResponse(
        {"error": {"code": exc.code, "message": exc.message}},
        status_code=exc.status_code,
    )
