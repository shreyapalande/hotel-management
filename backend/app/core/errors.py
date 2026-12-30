"""Application errors, and the handler that turns them into our JSON error format:
{"error": {"code": "UPPER_SNAKE", "message": "..."}}."""

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class AppError(Exception):
    """Base for errors reported to the client.

    Subclasses set status_code, code (UPPER_SNAKE), a default message and,
    optionally, response headers. Services raise them; the handler registered
    in main.py builds the response.
    """

    status_code: int = 400
    code: str = "BAD_REQUEST"
    message: str = "Bad request"
    headers: dict[str, str] | None = None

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
        headers=exc.headers,
    )


async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """The catch-all: a bug, or a database CHECK that no service caught.

    Nothing from `exc` goes in the body: a database error names tables,
    constraints and the row's values. Starlette raises it again after this
    response, so the server still logs the traceback.
    """
    return JSONResponse(
        {"error": {"code": "INTERNAL_ERROR", "message": "Something went wrong"}},
        status_code=500,
    )


async def validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """FastAPI's 422 in our format, plus one message per field for forms:
    {"error": {"code": "VALIDATION_ERROR", "message": "...", "fields": {"password": "..."}}}
    """
    assert isinstance(exc, RequestValidationError)
    fields: dict[str, str] = {}
    for error in exc.errors():
        # loc is e.g. ("body", "password"); drop where it came from (body,
        # query...). An error about the whole body (e.g. bad JSON) keeps "body".
        loc = [str(part) for part in error["loc"]]
        name = ".".join(loc[1:]) or loc[0]
        fields.setdefault(name, error["msg"])  # first message per field
    return JSONResponse(
        {
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Some fields are invalid",
                "fields": fields,
            }
        },
        status_code=422,
    )
