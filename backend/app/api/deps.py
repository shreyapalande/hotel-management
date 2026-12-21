from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select

from app.core.errors import AppError
from app.core.permissions import ROLE_PERMISSIONS, Permission
from app.core.security import InvalidTokenError, decode_access_token
from app.db import SessionDep
from app.models import Membership, User

# auto_error=False: a missing or non-Bearer Authorization header gives None
# instead of FastAPI's own {"detail": ...} error, so we answer in our format.
bearer = HTTPBearer(auto_error=False)


class PropertyNotFoundError(AppError):
    status_code = 404
    code = "PROPERTY_NOT_FOUND"
    message = "Property not found"


class PermissionDeniedError(AppError):
    status_code = 403
    code = "PERMISSION_DENIED"
    message = "You do not have permission to perform this action"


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


def require_permission(permission: Permission) -> Callable[..., Awaitable[Membership]]:
    """Dependency for routes under /properties/{property_id}: returns the
    caller's Membership, so routes get the role without a second query.

    Not a member, or no such property: the same 404, so the API doesn't
    reveal which property ids exist. A member without the permission: 403.
    """

    async def dependency(
        property_id: int,
        user: CurrentUserDep,
        session: SessionDep,
    ) -> Membership:
        # Only memberships are queried, never properties: a missing property
        # and someone else's property must look the same.
        membership = await session.scalar(
            select(Membership).where(
                Membership.user_id == user.id,
                Membership.property_id == property_id,
            )
        )
        if membership is None:
            raise PropertyNotFoundError
        if permission not in ROLE_PERMISSIONS[membership.role]:
            raise PermissionDeniedError(f"Missing permission: {permission}")
        return membership

    return dependency
