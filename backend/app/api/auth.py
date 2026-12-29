from typing import Annotated

from fastapi import APIRouter, Cookie, Response, status

from app.config import get_settings
from app.db import SessionDep
from app.schemas.auth import (
    DemoLoginRequest,
    DemoStatusResponse,
    LoginRequest,
    RegisterRequest,
    TokenResponse,
)
from app.services import auth as auth_service
from app.services import demo as demo_service
from app.services.auth import InvalidRefreshTokenError

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE = "refresh_token"
# Must match where this router is mounted (main.py: /api/v1 + /auth): the
# browser then only sends the cookie to these endpoints, never to the rest of the API.
REFRESH_COOKIE_PATH = "/api/v1/auth"

RefreshCookie = Annotated[str | None, Cookie(alias=REFRESH_COOKIE)]


def _set_refresh_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        REFRESH_COOKIE,
        token,
        max_age=settings.refresh_token_days * 24 * 60 * 60,
        path=REFRESH_COOKIE_PATH,
        secure=settings.cookie_secure,
        httponly=True,  # JavaScript can't read it
        samesite="lax",  # not sent on cross-site POSTs: no CSRF on refresh/logout
    )


def _clear_refresh_cookie(response: Response) -> None:
    # Same attributes as when it was set, or the browser keeps the old cookie.
    response.delete_cookie(
        REFRESH_COOKIE,
        path=REFRESH_COOKIE_PATH,
        secure=get_settings().cookie_secure,
        httponly=True,
        samesite="lax",
    )


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(body: RegisterRequest, session: SessionDep, response: Response) -> TokenResponse:
    """Create an account and log it in."""
    user = await auth_service.register(
        session, email=body.email, password=body.password, full_name=body.full_name
    )
    tokens = await auth_service.issue_tokens(session, user.id)
    _set_refresh_cookie(response, tokens.refresh_token)
    return TokenResponse(access_token=tokens.access_token)


@router.post("/login")
async def login(body: LoginRequest, session: SessionDep, response: Response) -> TokenResponse:
    user = await auth_service.authenticate(session, email=body.email, password=body.password)
    tokens = await auth_service.issue_tokens(session, user.id)
    _set_refresh_cookie(response, tokens.refresh_token)
    return TokenResponse(access_token=tokens.access_token)


@router.get("/demo")
async def demo_status() -> DemoStatusResponse:
    """Whether the login page offers the demo."""
    return DemoStatusResponse(enabled=get_settings().demo_enabled)


@router.post("/demo")
async def demo_login(
    body: DemoLoginRequest, session: SessionDep, response: Response
) -> TokenResponse:
    """Log in to the demo hotel with this role; rebuilds the hotel when needed."""
    tokens = await demo_service.log_in(session, body.role)
    _set_refresh_cookie(response, tokens.refresh_token)
    return TokenResponse(access_token=tokens.access_token)


@router.post("/refresh")
async def refresh(
    session: SessionDep, response: Response, refresh_token: RefreshCookie = None
) -> TokenResponse:
    """New access token from the refresh cookie; the cookie is rotated too."""
    if refresh_token is None:
        raise InvalidRefreshTokenError
    tokens = await auth_service.rotate(session, refresh_token)
    _set_refresh_cookie(response, tokens.refresh_token)
    return TokenResponse(access_token=tokens.access_token)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    session: SessionDep, response: Response, refresh_token: RefreshCookie = None
) -> None:
    """Works without a valid access token, and when already logged out."""
    if refresh_token is not None:
        await auth_service.revoke(session, refresh_token)
    _clear_refresh_cookie(response)
