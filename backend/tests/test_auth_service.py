from datetime import timedelta

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core import security
from app.core.security import decode_access_token, hash_refresh_token
from app.models import RefreshToken, User
from app.services import auth
from app.services.auth import (
    EmailTakenError,
    InvalidCredentialsError,
    InvalidRefreshTokenError,
    authenticate,
    issue_tokens,
    register,
    revoke,
    rotate,
)

PASSWORD = "correct horse battery"


async def _register(session: AsyncSession, email: str = "ana@example.com") -> User:
    return await register(session, email=email, password=PASSWORD, full_name="Ana Lima")


async def _active_token_count(session: AsyncSession, user_id: int) -> int | None:
    return await session.scalar(
        select(func.count())
        .select_from(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
    )


async def _revoked_at(session: AsyncSession, raw_refresh_token: str) -> object:
    return await session.scalar(
        select(RefreshToken.revoked_at).where(
            RefreshToken.token_hash == hash_refresh_token(raw_refresh_token)
        )
    )


# --- register ---


async def test_register_stores_normalized_email_and_password_hash(
    db_session: AsyncSession,
) -> None:
    user = await register(
        db_session, email="  Ana@Example.COM ", password=PASSWORD, full_name="Ana Lima"
    )

    assert user.id is not None
    assert user.email == "ana@example.com"
    assert user.password_hash.startswith("$argon2id$")
    assert security.verify_password(PASSWORD, user.password_hash)
    # Server default came back with the INSERT: reading it must not need a lazy load.
    assert user.created_at is not None


async def test_register_duplicate_email_any_case_is_rejected(db_session: AsyncSession) -> None:
    await _register(db_session, "ana@example.com")

    with pytest.raises(EmailTakenError):
        await _register(db_session, "ANA@example.com")

    # Only the failed insert was rolled back; the session still works.
    await _register(db_session, "bo@example.com")
    count = await db_session.scalar(select(func.count()).select_from(User))
    assert count == 2


# --- authenticate ---


async def test_authenticate_returns_user(db_session: AsyncSession) -> None:
    user = await _register(db_session)

    found = await authenticate(db_session, email=" ANA@example.com", password=PASSWORD)

    assert found.id == user.id


async def test_wrong_password_and_unknown_email_give_the_same_error(
    db_session: AsyncSession,
) -> None:
    await _register(db_session)

    with pytest.raises(InvalidCredentialsError) as wrong_password:
        await authenticate(db_session, email="ana@example.com", password="wrong password")
    with pytest.raises(InvalidCredentialsError) as unknown_email:
        await authenticate(db_session, email="nobody@example.com", password=PASSWORD)

    assert str(wrong_password.value) == str(unknown_email.value)


async def test_unknown_email_still_checks_a_password_hash(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    checked: list[str] = []

    def spy(plain: str, hashed: str) -> bool:
        checked.append(hashed)
        return security.verify_password(plain, hashed)

    monkeypatch.setattr(auth, "verify_password", spy)

    with pytest.raises(InvalidCredentialsError):
        await authenticate(db_session, email="nobody@example.com", password=PASSWORD)

    assert checked == [security.DUMMY_HASH]


# --- issue_tokens ---


async def test_issue_tokens_stores_only_the_hash(db_session: AsyncSession) -> None:
    user = await _register(db_session)

    tokens = await issue_tokens(db_session, user.id)

    assert decode_access_token(tokens.access_token) == user.id
    token_hash = hash_refresh_token(tokens.refresh_token)
    row = await db_session.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    assert row is not None
    assert row.user_id == user.id
    assert row.revoked_at is None
    assert row.expires_at - row.created_at == timedelta(days=get_settings().refresh_token_days)
    raw_stored = await db_session.scalar(
        select(func.count())
        .select_from(RefreshToken)
        .where(RefreshToken.token_hash == tokens.refresh_token)
    )
    assert raw_stored == 0


# --- rotate ---


async def test_rotate_returns_a_new_pair_and_revokes_the_old_token(
    db_session: AsyncSession,
) -> None:
    user = await _register(db_session)
    first = await issue_tokens(db_session, user.id)

    second = await rotate(db_session, first.refresh_token)

    assert second.refresh_token != first.refresh_token
    assert decode_access_token(second.access_token) == user.id
    assert await _revoked_at(db_session, first.refresh_token) is not None
    assert await _revoked_at(db_session, second.refresh_token) is None
    # The new token rotates too.
    await rotate(db_session, second.refresh_token)


async def test_reusing_a_rotated_token_revokes_all_of_the_users_tokens(
    db_session: AsyncSession,
) -> None:
    user = await _register(db_session, "ana@example.com")
    other = await _register(db_session, "bo@example.com")
    first = await issue_tokens(db_session, user.id)
    second = await rotate(db_session, first.refresh_token)
    await issue_tokens(db_session, user.id)  # e.g. another device
    others_tokens = await issue_tokens(db_session, other.id)

    with pytest.raises(InvalidRefreshTokenError):
        await rotate(db_session, first.refresh_token)

    assert await _active_token_count(db_session, user.id) == 0
    with pytest.raises(InvalidRefreshTokenError):
        await rotate(db_session, second.refresh_token)
    # Other users are untouched.
    assert await _active_token_count(db_session, other.id) == 1
    await rotate(db_session, others_tokens.refresh_token)


async def test_reuse_revocation_survives_the_rollback_after_the_error(
    db_session: AsyncSession,
) -> None:
    user = await _register(db_session)
    token_a = await issue_tokens(db_session, user.id)
    token_b = await rotate(db_session, token_a.refresh_token)

    with pytest.raises(InvalidRefreshTokenError):
        await rotate(db_session, token_a.refresh_token)
    # What get_session does on an error: roll back anything not committed.
    await db_session.rollback()

    # B is still revoked: the revocation was committed before the raise.
    with pytest.raises(InvalidRefreshTokenError):
        await rotate(db_session, token_b.refresh_token)


async def test_expired_token_is_rejected_without_revoking_others(
    db_session: AsyncSession,
) -> None:
    user = await _register(db_session)
    expiring = await issue_tokens(db_session, user.id)
    await issue_tokens(db_session, user.id)
    await db_session.execute(
        update(RefreshToken)
        .where(RefreshToken.token_hash == hash_refresh_token(expiring.refresh_token))
        .values(expires_at=func.now() - timedelta(seconds=1))
    )
    await db_session.commit()

    with pytest.raises(InvalidRefreshTokenError):
        await rotate(db_session, expiring.refresh_token)

    assert await _active_token_count(db_session, user.id) == 2


async def test_unknown_refresh_token_is_rejected(db_session: AsyncSession) -> None:
    with pytest.raises(InvalidRefreshTokenError):
        await rotate(db_session, "not-a-token-we-issued")


# --- revoke ---


async def test_revoked_token_cannot_be_rotated(db_session: AsyncSession) -> None:
    user = await _register(db_session)
    tokens = await issue_tokens(db_session, user.id)

    await revoke(db_session, tokens.refresh_token)

    assert await _revoked_at(db_session, tokens.refresh_token) is not None
    with pytest.raises(InvalidRefreshTokenError):
        await rotate(db_session, tokens.refresh_token)


async def test_revoke_ignores_unknown_and_already_revoked_tokens(
    db_session: AsyncSession,
) -> None:
    user = await _register(db_session)
    tokens = await issue_tokens(db_session, user.id)
    await revoke(db_session, tokens.refresh_token)

    await revoke(db_session, tokens.refresh_token)
    await revoke(db_session, "not-a-token-we-issued")
