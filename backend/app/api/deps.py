from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.security import InvalidTokenError, decode_access_token
from app.db import SessionDep
from app.models import User

# auto_error=False: a missing or non-Bearer Authorization header gives None
# instead of FastAPI's own {"detail": ...} error, so we answer in our format.
bearer = HTTPBearer(auto_error=False)


async def get_current_user(
    session: SessionDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> User:
    """The user whose access token came in `Authorization: Bearer <token>`.

    Raises InvalidTokenError (401) when the header is missing, the token is
    invalid or expired, or the user no longer exists.
    """
    if credentials is None:
        raise InvalidTokenError
    user_id = decode_access_token(credentials.credentials)  # raises InvalidTokenError
    # A valid token can outlive its user (deleted account): check the user exists.
    user = await session.get(User, user_id)
    if user is None:
        raise InvalidTokenError
    return user


CurrentUserDep = Annotated[User, Depends(get_current_user)]
