from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from httpx import AsyncClient, Response
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth import REFRESH_COOKIE, REFRESH_COOKIE_PATH
from app.config import get_settings
from app.core.security import ALGORITHM, decode_access_token
from app.models import RefreshToken, User

REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
REFRESH = "/api/v1/auth/refresh"
LOGOUT = "/api/v1/auth/logout"
ME = "/api/v1/users/me"

NEW_USER = {"email": "ana@example.com", "password": "correct horse battery", "full_name": "Ana"}


async def _register(client: AsyncClient, **overrides: str) -> Response:
    response = await client.post(REGISTER, json=NEW_USER | overrides)
    assert response.status_code == 201, response.text
    return response


def _refresh_set_cookie(response: Response) -> set[str]:
    """Attributes of the response's refresh cookie, lowercased: {"httponly", "path=/..."}."""
    headers = [
        h for h in response.headers.get_list("set-cookie") if h.startswith(f"{REFRESH_COOKIE}=")
    ]
    assert len(headers) == 1, headers
    _, *attributes = headers[0].split(";")
    return {a.strip().lower() for a in attributes}


async def _refresh_with(client: AsyncClient, token: str) -> Response:
    # An explicit Cookie header replaces the client's cookie jar for this request.
    return await client.post(REFRESH, headers={"Cookie": f"{REFRESH_COOKIE}={token}"})


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _error(response: Response) -> Any:
    return response.json()["error"]


# --- register ---


async def test_register_creates_the_user_and_logs_them_in(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    response = await _register(client, email="  Ana@Example.com ")

    body = response.json()
    assert body["token_type"] == "bearer"
    user = await db_session.get(User, decode_access_token(body["access_token"]))
    assert user is not None
    assert user.email == "ana@example.com"
    days = get_settings().refresh_token_days
    assert _refresh_set_cookie(response) >= {
        "httponly",
        "secure",
        "samesite=lax",
        f"path={REFRESH_COOKIE_PATH}",
        f"max-age={days * 24 * 60 * 60}",
    }


async def test_register_with_a_taken_email_is_a_409(client: AsyncClient) -> None:
    await _register(client)

    response = await client.post(REGISTER, json=NEW_USER | {"email": "ANA@example.com"})

    assert response.status_code == 409
    assert _error(response)["code"] == "EMAIL_TAKEN"


async def test_invalid_register_fields_use_our_error_format(client: AsyncClient) -> None:
    response = await client.post(
        REGISTER, json={"email": "not-an-email", "password": "short", "full_name": "   "}
    )

    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "VALIDATION_ERROR"
    assert set(error["fields"]) == {"email", "password", "full_name"}


async def test_password_longer_than_128_is_rejected(client: AsyncClient) -> None:
    response = await client.post(REGISTER, json=NEW_USER | {"password": "x" * 129})

    assert response.status_code == 422
    assert set(_error(response)["fields"]) == {"password"}


# --- login ---


async def test_login_returns_a_token_and_sets_the_cookie(client: AsyncClient) -> None:
    registered = await _register(client)
    client.cookies.clear()

    response = await client.post(
        LOGIN, json={"email": "ANA@example.com", "password": NEW_USER["password"]}
    )

    assert response.status_code == 200
    user_id = decode_access_token(registered.json()["access_token"])
    assert decode_access_token(response.json()["access_token"]) == user_id
    assert "httponly" in _refresh_set_cookie(response)


async def test_wrong_password_and_unknown_email_get_the_same_401(client: AsyncClient) -> None:
    await _register(client)

    wrong_password = await client.post(
        LOGIN, json={"email": NEW_USER["email"], "password": "wrong password"}
    )
    unknown_email = await client.post(
        LOGIN, json={"email": "nobody@example.com", "password": NEW_USER["password"]}
    )

    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json()
    assert _error(wrong_password)["code"] == "INVALID_CREDENTIALS"


# --- refresh ---


async def test_refresh_rotates_the_cookie(client: AsyncClient) -> None:
    registered = await _register(client)
    old_cookie = registered.cookies[REFRESH_COOKIE]

    response = await client.post(REFRESH)  # cookie jar sends the cookie

    assert response.status_code == 200
    user_id = decode_access_token(registered.json()["access_token"])
    assert decode_access_token(response.json()["access_token"]) == user_id
    assert response.cookies[REFRESH_COOKIE] != old_cookie
    # And the new cookie works.
    assert (await client.post(REFRESH)).status_code == 200


async def test_refresh_without_a_cookie_is_a_401(client: AsyncClient) -> None:
    response = await client.post(REFRESH)

    assert response.status_code == 401
    assert _error(response)["code"] == "INVALID_REFRESH_TOKEN"


async def test_reusing_an_old_cookie_logs_the_user_out_everywhere(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    registered = await _register(client)
    cookie_a = registered.cookies[REFRESH_COOKIE]
    cookie_b = (await client.post(REFRESH)).cookies[REFRESH_COOKIE]

    reused = await _refresh_with(client, cookie_a)

    assert reused.status_code == 401
    # Through the real get_session, which rolls back after the error: the
    # revocation must still be there.
    assert (await _refresh_with(client, cookie_b)).status_code == 401
    user_id = decode_access_token(registered.json()["access_token"])
    active = await db_session.scalar(
        select(func.count())
        .select_from(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
    )
    assert active == 0


# --- logout ---


async def test_logout_revokes_and_clears_the_cookie(client: AsyncClient) -> None:
    registered = await _register(client)
    cookie = registered.cookies[REFRESH_COOKIE]

    response = await client.post(LOGOUT)

    assert response.status_code == 204
    assert {"max-age=0", f"path={REFRESH_COOKIE_PATH}"} <= _refresh_set_cookie(response)
    assert REFRESH_COOKIE not in client.cookies
    assert (await _refresh_with(client, cookie)).status_code == 401


async def test_logout_without_a_cookie_still_succeeds(client: AsyncClient) -> None:
    response = await client.post(LOGOUT)

    assert response.status_code == 204


# --- /users/me (get_current_user) ---


async def test_me_returns_the_current_user(client: AsyncClient) -> None:
    token = (await _register(client)).json()["access_token"]

    response = await client.get(ME, headers=_bearer(token))

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == decode_access_token(token)
    assert body["email"] == NEW_USER["email"]
    assert body["full_name"] == NEW_USER["full_name"]
    assert body["is_demo"] is False
    assert set(body) == {"id", "email", "full_name", "is_demo", "created_at"}  # never the hash


async def test_me_without_a_token_is_a_401(client: AsyncClient) -> None:
    response = await client.get(ME)

    assert response.status_code == 401
    assert _error(response)["code"] == "INVALID_TOKEN"
    assert response.headers["WWW-Authenticate"] == "Bearer"


async def test_me_with_a_non_bearer_header_is_a_401(client: AsyncClient) -> None:
    response = await client.get(ME, headers={"Authorization": "Basic YW5hOnB3"})

    assert response.status_code == 401
    assert _error(response)["code"] == "INVALID_TOKEN"


async def test_me_with_a_garbage_token_is_a_401(client: AsyncClient) -> None:
    response = await client.get(ME, headers=_bearer("not-a-jwt"))

    assert response.status_code == 401
    assert _error(response)["code"] == "INVALID_TOKEN"


async def test_me_with_an_expired_token_is_a_401(client: AsyncClient) -> None:
    token = (await _register(client)).json()["access_token"]
    claims = jwt.decode(token, options={"verify_signature": False})
    expired = jwt.encode(
        claims | {"exp": datetime.now(UTC) - timedelta(seconds=1)},
        get_settings().jwt_secret.get_secret_value(),
        algorithm=ALGORITHM,
    )

    response = await client.get(ME, headers=_bearer(expired))

    assert response.status_code == 401
    assert _error(response)["code"] == "INVALID_TOKEN"


async def test_me_for_a_deleted_user_is_a_401(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    token = (await _register(client)).json()["access_token"]
    await db_session.execute(delete(User).where(User.id == decode_access_token(token)))
    await db_session.commit()

    response = await client.get(ME, headers=_bearer(token))

    assert response.status_code == 401
    assert _error(response)["code"] == "INVALID_TOKEN"
