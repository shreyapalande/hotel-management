"""Small helpers to build test data. They flush (so ids exist) but don't
commit; each test's transaction is rolled back at the end anyway."""

import secrets
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Role
from app.core.security import create_access_token
from app.models import Cabin, Guest, Invitation, Membership, Property, User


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


async def make_cabin(
    db: AsyncSession,
    prop: Property,
    name: str = "Cabin 1",
    *,
    max_capacity: int = 2,
    regular_price: Decimal = Decimal("100.00"),
    discount: Decimal = Decimal("0.00"),
) -> Cabin:
    cabin = Cabin(
        property_id=prop.id,
        name=name,
        max_capacity=max_capacity,
        regular_price=regular_price,
        discount=discount,
    )
    db.add(cabin)
    await db.flush()
    return cabin


async def make_guest(
    db: AsyncSession,
    prop: Property,
    full_name: str = "Ann Lee",
    *,
    email: str | None = None,
    phone: str | None = None,
) -> Guest:
    # No email by default, so two guests never clash on it by accident.
    guest = Guest(property_id=prop.id, full_name=full_name, email=email, phone=phone)
    db.add(guest)
    await db.flush()
    return guest


def auth_headers(user: User) -> dict[str, str]:
    # A token made directly: no login round trip, so the matrix stays fast.
    return {"Authorization": f"Bearer {create_access_token(user.id)}"}
