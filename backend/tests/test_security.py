import warnings
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
import pytest
from jwt.warnings import InsecureKeyLengthWarning

from app.config import get_settings
from app.core.security import (
    ALGORITHM,
    DUMMY_HASH,
    InvalidTokenError,
    create_access_token,
    decode_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    verify_password,
)


def _secret() -> str:
    return get_settings().jwt_secret.get_secret_value()


def _encode(
    *,
    drop: tuple[str, ...] = (),
    secret: str | None = None,
    algorithm: str = ALGORITHM,
    **overrides: Any,
) -> str:
    """A token signed like ours, with claims overridden or dropped."""
    now = datetime.now(UTC)
    claims: dict[str, Any] = {
        "sub": "42",
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=15),
    } | overrides
    for name in drop:
        del claims[name]
    with warnings.catch_warnings():
        # Signing with HS512 on purpose (to test it's rejected): our secret is
        # long enough for HS256 but pyjwt warns it's short for SHA-512.
        warnings.simplefilter("ignore", InsecureKeyLengthWarning)
        return jwt.encode(claims, _secret() if secret is None else secret, algorithm=algorithm)


# --- Passwords ---


def test_password_round_trip() -> None:
    hashed = hash_password("correct horse")

    assert hashed != "correct horse"
    assert hashed.startswith("$argon2id$")
    assert verify_password("correct horse", hashed)
    assert not verify_password("wrong horse", hashed)


def test_same_password_hashes_differently() -> None:
    # Salted: equal passwords don't produce equal hashes.
    assert hash_password("same") != hash_password("same")


def test_dummy_hash_is_a_real_hash() -> None:
    # Login verifies against it for unknown emails: it must verify (and fail),
    # not raise.
    assert not verify_password("anything", DUMMY_HASH)


# --- Access tokens ---


def test_access_token_round_trip() -> None:
    assert decode_access_token(create_access_token(42)) == 42


def test_access_token_claims_and_lifetime() -> None:
    claims = jwt.decode(create_access_token(7), _secret(), algorithms=[ALGORITHM])

    assert claims["sub"] == "7"
    assert claims["type"] == "access"
    assert claims["exp"] - claims["iat"] == get_settings().access_token_minutes * 60


def test_our_encode_helper_makes_valid_tokens() -> None:
    # Guards the tests below: they fail for the change they make, not by accident.
    assert decode_access_token(_encode()) == 42


@pytest.mark.parametrize(
    "token",
    [
        pytest.param(
            _encode(exp=datetime.now(UTC) - timedelta(seconds=1)),
            id="expired",
        ),
        pytest.param(_encode(secret="another-secret-" + "y" * 32), id="other-secret"),
        pytest.param(_encode(type="refresh"), id="wrong-type"),
        pytest.param(_encode(drop=("exp",)), id="missing-exp"),
        pytest.param(_encode(drop=("iat",)), id="missing-iat"),
        pytest.param(_encode(drop=("sub",)), id="missing-sub"),
        pytest.param(_encode(drop=("type",)), id="missing-type"),
        pytest.param(_encode(sub="abc"), id="non-numeric-sub"),
        pytest.param(_encode(sub="-1"), id="negative-sub"),
        pytest.param(_encode(sub=42), id="int-sub"),
        pytest.param(_encode(algorithm="HS512"), id="other-algorithm"),
        pytest.param("not-a-jwt", id="garbage"),
        pytest.param("", id="empty"),
    ],
)
def test_invalid_access_tokens_are_rejected(token: str) -> None:
    with pytest.raises(InvalidTokenError):
        decode_access_token(token)


def test_unsigned_token_is_rejected() -> None:
    # alg "none": no signature at all. Must never be accepted.
    claims = jwt.decode(_encode(), _secret(), algorithms=[ALGORITHM])
    unsigned = jwt.encode(claims, None, algorithm="none")

    with pytest.raises(InvalidTokenError):
        decode_access_token(unsigned)


def test_tampered_payload_is_rejected() -> None:
    # User 2's header and payload with user 1's signature.
    header, payload, _ = create_access_token(2).split(".")
    *_, signature_of_user_1 = create_access_token(1).split(".")

    with pytest.raises(InvalidTokenError):
        decode_access_token(f"{header}.{payload}.{signature_of_user_1}")


def test_invalid_token_error_is_a_401() -> None:
    error = InvalidTokenError()

    assert (error.status_code, error.code) == (401, "INVALID_TOKEN")


# --- Refresh tokens ---


def test_new_refresh_tokens_are_random() -> None:
    tokens = {new_refresh_token() for _ in range(100)}

    assert len(tokens) == 100
    assert all(len(token) == 43 for token in tokens)  # 32 bytes, base64url, no padding


def test_refresh_token_hash_is_sha256_hex() -> None:
    token = new_refresh_token()
    hashed = hash_refresh_token(token)

    assert hashed == hash_refresh_token(token)  # deterministic: lookups rely on it
    assert len(hashed) == 64  # fits refresh_tokens.token_hash
    assert all(c in "0123456789abcdef" for c in hashed)
    assert hashed != token
    assert hash_refresh_token(new_refresh_token()) != hashed
