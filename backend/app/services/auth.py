"""Auth rules: registration, login, refresh token rotation and logout."""

import asyncio
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import func, insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.errors import AppError
from app.core.security import (
    DUMMY_HASH,
    create_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    verify_password,
)
from app.models import RefreshToken, User

_UNIQUE_VIOLATION = "23505"  # Postgres SQLSTATE
_EMAIL_UNIQUE_CONSTRAINT = "uq_users_email"


class EmailTakenError(AppError):
    status_code = 409
    code = "EMAIL_TAKEN"
    message = "An account with this email already exists"


class InvalidCredentialsError(AppError):
    status_code = 401
    code = "INVALID_CREDENTIALS"
    message = "Incorrect email or password"


class InvalidRefreshTokenError(AppError):
    status_code = 401
    code = "INVALID_REFRESH_TOKEN"
    message = "Your session has ended. Please log in again"


@dataclass(frozen=True)
class IssuedTokens:
    access_token: str
    refresh_token: str  # raw value for the cookie; only its hash is stored


def normalize_email(email: str) -> str:
    return email.strip().lower()


# --- Registration and login ---


async def register(session: AsyncSession, *, email: str, password: str, full_name: str) -> User:
    # Argon2 takes tens of ms of CPU: run it in a thread so the event loop
    # keeps serving other requests meanwhile.
    password_hash = await asyncio.to_thread(hash_password, password)
    user = User(email=normalize_email(email), password_hash=password_hash, full_name=full_name)
    session.add(user)
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        # The unique constraint is the real guard: a SELECT first would still
        # let two simultaneous sign-ups through to the INSERT.
        if _violates_unique(error, _EMAIL_UNIQUE_CONSTRAINT):
            raise EmailTakenError from None
        raise
    return user


async def authenticate(session: AsyncSession, *, email: str, password: str) -> User:
    user = await session.scalar(select(User).where(User.email == normalize_email(email)))
    if user is None:
        # Same work and same error as a wrong password, so neither the
        # response time nor the message reveals which emails have accounts.
        await asyncio.to_thread(verify_password, password, DUMMY_HASH)
        raise InvalidCredentialsError
    if not await asyncio.to_thread(verify_password, password, user.password_hash):
        raise InvalidCredentialsError
    return user


# --- Tokens ---


async def issue_tokens(session: AsyncSession, user_id: int) -> IssuedTokens:
    """New access token and refresh token, after login or registration."""
    tokens = await _add_tokens(session, user_id)
    await session.commit()
    return tokens


async def rotate(session: AsyncSession, raw_refresh_token: str) -> IssuedTokens:
    """Swap a valid refresh token for a new pair. Reuse of a revoked token
    revokes every token of that user."""
    token_hash = hash_refresh_token(raw_refresh_token)

    # Check and revoke in one statement: of two simultaneous refreshes with the
    # same token, only one matches `revoked_at IS NULL`.
    user_id = await session.scalar(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == token_hash,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > func.now(),
        )
        .values(revoked_at=func.now())
        .returning(RefreshToken.user_id)
    )
    if user_id is not None:
        if not get_settings().demo_enabled and await _is_demo(session, user_id):
            # The demo was switched off. Commit, so this session stays ended
            # when it is switched on again.
            await session.commit()
            raise InvalidRefreshTokenError
        tokens = await _add_tokens(session, user_id)
        await session.commit()
        return tokens

    # Not usable: unknown, expired, or already revoked.
    row = (
        await session.execute(
            select(RefreshToken.user_id, RefreshToken.revoked_at).where(
                RefreshToken.token_hash == token_hash
            )
        )
    ).one_or_none()
    # Not for demo users: visitors share them, so one visitor could log out all.
    if row is not None and row.revoked_at is not None and not await _is_demo(session, row.user_id):
        # A revoked token came back: it may have been stolen. Log the user out
        # everywhere. Commit before raising, or get_session's cleanup would roll
        # the revocation back.
        await _revoke_all(session, row.user_id)
        await session.commit()
    raise InvalidRefreshTokenError


async def revoke(session: AsyncSession, raw_refresh_token: str) -> None:
    """Logout. Unknown or already revoked tokens are ignored: logout always works."""
    await session.execute(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == hash_refresh_token(raw_refresh_token),
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=func.now())
    )
    await session.commit()


# --- Helpers ---


async def _add_tokens(session: AsyncSession, user_id: int) -> IssuedTokens:
    """Store a new refresh token (hash only) without committing."""
    raw = new_refresh_token()
    days = get_settings().refresh_token_days
    await session.execute(
        insert(RefreshToken).values(
            user_id=user_id,
            token_hash=hash_refresh_token(raw),
            # The database's clock, like every comparison against expires_at.
            expires_at=func.now() + timedelta(days=days),
        )
    )
    return IssuedTokens(access_token=create_access_token(user_id), refresh_token=raw)


async def _is_demo(session: AsyncSession, user_id: int) -> bool:
    return await session.scalar(select(User.is_demo).where(User.id == user_id)) is True


async def _revoke_all(session: AsyncSession, user_id: int) -> None:
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=func.now())
    )


def _violates_unique(error: IntegrityError, constraint: str) -> bool:
    # sqlstate is set by SQLAlchemy's asyncpg adapter (error.orig); the
    # constraint name lives on the asyncpg exception that adapter wraps.
    orig = error.orig
    return (
        getattr(orig, "sqlstate", None) == _UNIQUE_VIOLATION
        and getattr(getattr(orig, "__cause__", None), "constraint_name", None) == constraint
    )
