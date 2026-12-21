"""Password hashing, access tokens (JWT) and refresh tokens."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

import jwt
from pwdlib import PasswordHash

from app.config import get_settings
from app.core.errors import AppError

ALGORITHM = "HS256"
ACCESS_TOKEN_TYPE = "access"
_REQUIRED_CLAIMS = ["exp", "iat", "sub", "type"]

_password_hash = PasswordHash.recommended()  # Argon2id


class InvalidTokenError(AppError):
    status_code = 401
    code = "INVALID_TOKEN"
    message = "Invalid or expired token"
    # A 401 must say which auth scheme the client should use (RFC 9110).
    headers = {"WWW-Authenticate": "Bearer"}


# --- Passwords ---


def hash_password(plain: str) -> str:
    return _password_hash.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    # Raises pwdlib's UnknownHashError if `hashed` isn't a hash it recognises:
    # corrupt data in the database is a bug to surface, not a wrong password.
    return _password_hash.verify(plain, hashed)


# Login checks the password against this when the email is unknown, so an
# unknown email takes as long as a wrong password and response times don't
# reveal which emails have accounts.
DUMMY_HASH = hash_password("dummy password, never matches")


# --- Access tokens (JWT) ---


def create_access_token(user_id: int) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    claims = {
        "sub": str(user_id),
        "type": ACCESS_TOKEN_TYPE,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(claims, settings.jwt_secret.get_secret_value(), algorithm=ALGORITHM)


def decode_access_token(token: str) -> int:
    """Return the token's user id, or raise InvalidTokenError for any problem."""
    settings = get_settings()
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            # Fixed list: the token's own header never chooses the algorithm.
            algorithms=[ALGORITHM],
            options={"require": _REQUIRED_CLAIMS},
        )
    except jwt.PyJWTError:
        # `from None`: pyjwt's reason (expired, bad signature...) stays internal.
        raise InvalidTokenError from None

    if claims["type"] != ACCESS_TOKEN_TYPE:
        raise InvalidTokenError

    # pyjwt already checks that sub is a string; it must also be our plain user id.
    sub = claims["sub"]
    if not (sub.isascii() and sub.isdigit()):
        raise InvalidTokenError
    return int(sub)


# --- Refresh tokens ---


def new_refresh_token() -> str:
    return secrets.token_urlsafe(32)  # 256 random bits


def hash_refresh_token(token: str) -> str:
    # Plain SHA-256, not Argon2: the token is 256 random bits, so it can't be
    # guessed, and the hash must be deterministic to look the row up by it.
    return hashlib.sha256(token.encode()).hexdigest()  # 64 hex chars
