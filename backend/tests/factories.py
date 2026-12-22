"""Small helpers to build test data. They flush (so ids exist) but don't
commit; each test's transaction is rolled back at the end anyway."""

import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Role
from app.core.security import create_access_token
from app.models import Invitation, Membership, Property, User


async def make_user(db: AsyncSession, email: str, full_name: str | None = None) -> User:
    # Placeholder hash: tests authenticate with auth_headers(), never by password.
    user = User(email=email, password_hash="x", full_name=full_name or email)
    db.add(user)
    await db.flush()
    return user


async def make_property(db: AsyncSession, owner: User, name: str = "Lakeside Lodge") -> Property:
    prop = Property(name=name)
    db.add(prop)
    await db.flush()
    await add_member(db, prop, owner, Role.OWNER)
    return prop


async def add_member(db: AsyncSession, prop: Property, user: User, role: Role) -> Membership:
    membership = Membership(user_id=user.id, property_id=prop.id, role=role)
    db.add(membership)
    await db.flush()
    return membership


async def make_invitation(
    db: AsyncSession, prop: Property, email: str, role: Role = Role.VIEWER
) -> Invitation:
    """An open invitation. Its token is unknown: for tests that act on the row."""
    invitation = Invitation(
        property_id=prop.id,
        email=email,
        role=role,
        token_hash=secrets.token_hex(32),
        expires_at=datetime.now(UTC) + timedelta(days=7),
    )
    db.add(invitation)
    await db.flush()
    return invitation


def auth_headers(user: User) -> dict[str, str]:
    # A token made directly: no login round trip, so the matrix stays fast.
    return {"Authorization": f"Bearer {create_access_token(user.id)}"}
