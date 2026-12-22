"""The invitations service, called directly. Step 6 tests the routes."""

import hashlib
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import Role
from app.models import Invitation, Membership, Property, User
from app.services.invitations import (
    AlreadyMemberError,
    InvitationConflictError,
    InvitationEmailMismatchError,
    InvitationExpiredError,
    InvitationNotFoundError,
    InvitationUsedError,
    accept_invitation,
    create_invitation,
    list_open_invitations,
    preview_invitation,
    revoke_invitation,
)
from app.services.members import RoleNotAssignableError


@dataclass
class World:
    lodge: Property
    owner: Membership
    manager: Membership
    other_owner: Membership  # owner of another property
    invitee: User  # new@example.com, not a member anywhere
    stranger: User  # a different account


async def _user(db: AsyncSession, email: str) -> User:
    user = User(email=email, password_hash="x", full_name=email)
    db.add(user)
    await db.flush()
    return user


async def _member(db: AsyncSession, prop: Property, user: User, role: Role) -> Membership:
    membership = Membership(user_id=user.id, property_id=prop.id, role=role)
    db.add(membership)
    await db.flush()
    return membership


@pytest.fixture
async def world(db_session: AsyncSession) -> World:
    lodge = Property(name="Lakeside Lodge")
    other = Property(name="Other Hotel")
    db_session.add_all([lodge, other])
    await db_session.flush()
    return World(
        lodge=lodge,
        owner=await _member(
            db_session, lodge, await _user(db_session, "o@example.com"), Role.OWNER
        ),
        manager=await _member(
            db_session, lodge, await _user(db_session, "m@example.com"), Role.MANAGER
        ),
        other_owner=await _member(
            db_session, other, await _user(db_session, "x@example.com"), Role.OWNER
        ),
        invitee=await _user(db_session, "new@example.com"),
        stranger=await _user(db_session, "stranger@example.com"),
    )


async def _expire(db: AsyncSession, invitation: Invitation) -> None:
    invitation.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await db.flush()


# --- create_invitation ---


async def test_create_stores_hash_not_token_and_lowercases_email(
    db_session: AsyncSession, world: World
) -> None:
    invitation, token = await create_invitation(
        db_session, world.owner, "  New@Example.COM ", Role.VIEWER
    )

    assert invitation.email == "new@example.com"
    assert invitation.token_hash != token
    assert invitation.token_hash == hashlib.sha256(token.encode()).hexdigest()
    assert invitation.invited_by == world.owner.user_id
    assert invitation.expires_at > datetime.now(UTC) + timedelta(days=6)


async def test_create_refuses_role_not_below_own(db_session: AsyncSession, world: World) -> None:
    with pytest.raises(RoleNotAssignableError):
        await create_invitation(db_session, world.manager, "new@example.com", Role.MANAGER)


async def test_create_refuses_existing_member_any_case(
    db_session: AsyncSession, world: World
) -> None:
    with pytest.raises(AlreadyMemberError):
        await create_invitation(db_session, world.owner, "M@Example.com", Role.VIEWER)


async def test_simultaneous_invite_is_409_not_500(
    db_session: AsyncSession, world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Simulates another Manager's invite for the same email landing between
    # our "revoke open invites" step and our insert. The only flush() in
    # create_invitation is the one right after the revoke, so that's where
    # the competing row goes in (raw SQL, as another request would commit it).
    real_flush = db_session.flush

    async def flush_then_competing_invite() -> None:
        await real_flush()
        await db_session.execute(
            text(
                "INSERT INTO invitations (property_id, email, role, token_hash, expires_at) "
                "VALUES (:p, 'new@example.com', 'viewer', :h, now() + interval '7 days')"
            ),
            {"p": world.lodge.id, "h": "0" * 64},
        )

    monkeypatch.setattr(db_session, "flush", flush_then_competing_invite)

    with pytest.raises(InvitationConflictError):
        await create_invitation(db_session, world.manager, "new@example.com", Role.VIEWER)
    await db_session.rollback()  # the failed commit leaves the session needing one


async def test_reinvite_revokes_old_token(db_session: AsyncSession, world: World) -> None:
    _, old_token = await create_invitation(db_session, world.owner, "new@example.com", Role.VIEWER)
    _, new_token = await create_invitation(
        db_session, world.owner, "new@example.com", Role.FRONT_DESK
    )

    with pytest.raises(InvitationNotFoundError):
        await accept_invitation(db_session, world.invitee, old_token)
    membership = await accept_invitation(db_session, world.invitee, new_token)
    assert membership.role == Role.FRONT_DESK


# --- accept_invitation ---


async def test_accept_creates_membership(db_session: AsyncSession, world: World) -> None:
    invitation, token = await create_invitation(
        db_session, world.manager, "new@example.com", Role.VIEWER
    )

    membership = await accept_invitation(db_session, world.invitee, token)

    assert membership.user_id == world.invitee.id
    assert membership.property_id == world.lodge.id
    assert membership.role == Role.VIEWER
    assert membership.invited_by == world.manager.user_id
    accepted_at = await db_session.scalar(
        select(Invitation.accepted_at).where(Invitation.id == invitation.id)
    )
    assert accepted_at is not None


async def test_accept_with_other_account_is_refused(db_session: AsyncSession, world: World) -> None:
    _, token = await create_invitation(db_session, world.owner, "new@example.com", Role.VIEWER)

    with pytest.raises(InvitationEmailMismatchError):
        await accept_invitation(db_session, world.stranger, token)


async def test_accept_expired_is_refused(db_session: AsyncSession, world: World) -> None:
    invitation, token = await create_invitation(
        db_session, world.owner, "new@example.com", Role.VIEWER
    )
    await _expire(db_session, invitation)

    with pytest.raises(InvitationExpiredError):
        await accept_invitation(db_session, world.invitee, token)


async def test_accept_twice_is_refused(db_session: AsyncSession, world: World) -> None:
    _, token = await create_invitation(db_session, world.owner, "new@example.com", Role.VIEWER)
    await accept_invitation(db_session, world.invitee, token)

    with pytest.raises(InvitationUsedError):
        await accept_invitation(db_session, world.invitee, token)


async def test_accept_revoked_or_unknown_is_not_found(
    db_session: AsyncSession, world: World
) -> None:
    invitation, token = await create_invitation(
        db_session, world.owner, "new@example.com", Role.VIEWER
    )
    await revoke_invitation(db_session, world.owner, invitation.id)

    with pytest.raises(InvitationNotFoundError):
        await accept_invitation(db_session, world.invitee, token)
    with pytest.raises(InvitationNotFoundError):
        await accept_invitation(db_session, world.invitee, "not-a-real-token")


async def test_accept_when_already_member_is_409(db_session: AsyncSession, world: World) -> None:
    # Invited first, made a member another way before accepting: the
    # UNIQUE(user_id, property_id) constraint decides.
    _, token = await create_invitation(db_session, world.owner, "new@example.com", Role.VIEWER)
    await _member(db_session, world.lodge, world.invitee, Role.FRONT_DESK)

    with pytest.raises(AlreadyMemberError):
        await accept_invitation(db_session, world.invitee, token)
    await db_session.rollback()  # the failed commit leaves the session needing one


# --- preview_invitation ---


async def test_preview_shows_property_role_and_email(
    db_session: AsyncSession, world: World
) -> None:
    _, token = await create_invitation(db_session, world.owner, "new@example.com", Role.FRONT_DESK)

    invitation, property_name = await preview_invitation(db_session, token)

    assert property_name == "Lakeside Lodge"
    assert invitation.role == Role.FRONT_DESK
    assert invitation.email == "new@example.com"


async def test_preview_reports_used_and_expired(db_session: AsyncSession, world: World) -> None:
    _, used = await create_invitation(db_session, world.owner, "new@example.com", Role.VIEWER)
    await accept_invitation(db_session, world.invitee, used)
    expired, expired_token = await create_invitation(
        db_session, world.owner, "stranger@example.com", Role.VIEWER
    )
    await _expire(db_session, expired)

    with pytest.raises(InvitationUsedError):
        await preview_invitation(db_session, used)
    with pytest.raises(InvitationExpiredError):
        await preview_invitation(db_session, expired_token)
    with pytest.raises(InvitationNotFoundError):
        await preview_invitation(db_session, "not-a-real-token")


# --- list_open_invitations ---


async def test_list_open_only(db_session: AsyncSession, world: World) -> None:
    open_inv, _ = await create_invitation(db_session, world.owner, "a@example.com", Role.VIEWER)
    revoked, _ = await create_invitation(db_session, world.owner, "b@example.com", Role.VIEWER)
    await revoke_invitation(db_session, world.owner, revoked.id)
    expired, _ = await create_invitation(db_session, world.owner, "c@example.com", Role.VIEWER)
    await _expire(db_session, expired)
    _, accepted = await create_invitation(db_session, world.owner, "new@example.com", Role.VIEWER)
    await accept_invitation(db_session, world.invitee, accepted)
    await create_invitation(db_session, world.other_owner, "d@example.com", Role.VIEWER)

    result = await list_open_invitations(db_session, world.lodge.id)

    assert [i.id for i in result] == [open_inv.id]


# --- revoke_invitation ---


async def test_revoke_sets_revoked_at_and_is_idempotent(
    db_session: AsyncSession, world: World
) -> None:
    invitation, _ = await create_invitation(
        db_session, world.manager, "new@example.com", Role.VIEWER
    )

    await revoke_invitation(db_session, world.manager, invitation.id)
    await revoke_invitation(db_session, world.manager, invitation.id)  # no error

    revoked_at = await db_session.scalar(
        select(Invitation.revoked_at).where(Invitation.id == invitation.id)
    )
    assert revoked_at is not None


async def test_revoke_another_propertys_invite_is_404(
    db_session: AsyncSession, world: World
) -> None:
    theirs, _ = await create_invitation(
        db_session, world.other_owner, "new@example.com", Role.VIEWER
    )

    with pytest.raises(InvitationNotFoundError):
        await revoke_invitation(db_session, world.owner, theirs.id)

    revoked_at = await db_session.scalar(
        select(Invitation.revoked_at).where(Invitation.id == theirs.id)
    )
    assert revoked_at is None


async def test_manager_cannot_revoke_manager_invite(db_session: AsyncSession, world: World) -> None:
    invitation, _ = await create_invitation(
        db_session, world.owner, "new@example.com", Role.MANAGER
    )

    with pytest.raises(RoleNotAssignableError):
        await revoke_invitation(db_session, world.manager, invitation.id)


async def test_revoke_accepted_invite_is_refused(db_session: AsyncSession, world: World) -> None:
    invitation, token = await create_invitation(
        db_session, world.owner, "new@example.com", Role.VIEWER
    )
    await accept_invitation(db_session, world.invitee, token)

    with pytest.raises(InvitationUsedError):
        await revoke_invitation(db_session, world.owner, invitation.id)
