"""Invitations to join a property. The plain token exists only in the
create_invitation return value; the database stores its SHA-256 hash."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.permissions import Role, assignable_roles
from app.core.security import hash_refresh_token, new_refresh_token
from app.models import Invitation, Membership, Property, User
from app.services.members import RoleNotAssignableError

INVITE_DAYS = 7
# The partial unique index: one open invite per (property, email).
OPEN_INVITE_INDEX = "uq_invitations_open_property_id_email"


class AlreadyMemberError(AppError):
    status_code = 409
    code = "ALREADY_MEMBER"
    message = "This user is already a member of the property"


class InvitationNotFoundError(AppError):
    # Unknown and revoked tokens look the same.
    status_code = 404
    code = "INVITATION_NOT_FOUND"
    message = "Invitation not found"


class InvitationUsedError(AppError):
    status_code = 409
    code = "INVITATION_USED"
    message = "This invitation has already been used"


class InvitationExpiredError(AppError):
    status_code = 410
    code = "INVITATION_EXPIRED"
    message = "This invitation has expired"


class InvitationEmailMismatchError(AppError):
    status_code = 403
    code = "INVITATION_EMAIL_MISMATCH"
    message = "This invitation was sent to a different email address"


class InvitationConflictError(AppError):
    status_code = 409
    code = "INVITATION_CONFLICT"
    message = "This email was just invited by someone else. Refresh to see the invitation."


async def create_invitation(
    session: AsyncSession, actor: Membership, email: str, role: Role
) -> tuple[Invitation, str]:
    """Invite `email` to the actor's property. Returns the invitation and the
    plain token, the only time the token exists. An open invite for the same
    email is revoked, so re-inviting works as "resend"."""
    email = email.strip().lower()
    if role not in assignable_roles(actor.role):
        raise RoleNotAssignableError

    # 409 before any token is made.
    existing = await session.scalar(
        select(Membership.id)
        .join(User, User.id == Membership.user_id)
        .where(Membership.property_id == actor.property_id, User.email == email)
    )
    if existing is not None:
        raise AlreadyMemberError

    now = datetime.now(UTC)
    open_invites = await session.scalars(
        select(Invitation)
        .where(
            Invitation.property_id == actor.property_id,
            Invitation.email == email,
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
        )
        .with_for_update()
    )
    for old in open_invites:
        old.revoked_at = now
    # Send the revoke before the insert, so the one-open-invite index never
    # sees two open rows, whatever order the unit of work would choose.
    await session.flush()

    token = new_refresh_token()
    invitation = Invitation(
        property_id=actor.property_id,
        email=email,
        role=role,
        token_hash=hash_refresh_token(token),
        invited_by=actor.user_id,
        expires_at=now + timedelta(days=INVITE_DAYS),
    )
    session.add(invitation)
    try:
        await session.commit()
    except IntegrityError as e:
        # Two invites for the same email at the same moment: both found no
        # open invite (FOR UPDATE locks nothing when there are no rows), so
        # both inserted, and the index rejected the second. Only that
        # constraint means "conflict"; anything else is a real error.
        if OPEN_INVITE_INDEX not in str(e.orig):
            raise
        raise InvitationConflictError from e
    return invitation, token


def _ensure_usable(invitation: Invitation | None, now: datetime) -> Invitation:
    """The checks shared by preview and accept, in the order the UI reports them."""
    if invitation is None or invitation.revoked_at is not None:
        raise InvitationNotFoundError
    if invitation.accepted_at is not None:
        raise InvitationUsedError
    if invitation.expires_at <= now:
        raise InvitationExpiredError
    return invitation


async def accept_invitation(session: AsyncSession, user: User, token: str) -> Membership:
    """Join the property as the invited role. The logged-in user's email must
    match the invitation's."""
    now = datetime.now(UTC)
    invitation = _ensure_usable(
        await session.scalar(
            select(Invitation)
            .where(Invitation.token_hash == hash_refresh_token(token))
            .with_for_update()  # two accepts of one token can't both pass the checks
        ),
        now,
    )
    if invitation.email != user.email:  # both stored lowercase
        raise InvitationEmailMismatchError

    membership = Membership(
        user_id=user.id,
        property_id=invitation.property_id,
        role=invitation.role,
        invited_by=invitation.invited_by,
    )
    session.add(membership)
    invitation.accepted_at = now
    try:
        await session.commit()
    except IntegrityError as e:
        # Not checked first: two accepts at once would race. UNIQUE(user_id,
        # property_id) decides; get_session rolls back accepted_at too.
        raise AlreadyMemberError from e
    return membership


async def preview_invitation(session: AsyncSession, token: str) -> tuple[Invitation, str]:
    """The invitation and its property's name, for the "Join X as Y" page.

    Same errors as accept, except the email check: the page shows the invited
    email, and accept enforces the match.
    """
    row = (
        await session.execute(
            select(Invitation, Property.name)
            .join(Property, Property.id == Invitation.property_id)
            .where(Invitation.token_hash == hash_refresh_token(token))
        )
    ).one_or_none()
    if row is None:
        raise InvitationNotFoundError
    invitation, property_name = row
    _ensure_usable(invitation, datetime.now(UTC))
    return invitation, property_name


async def list_open_invitations(session: AsyncSession, property_id: int) -> list[Invitation]:
    """Not accepted, not revoked, not expired; newest first."""
    result = await session.scalars(
        select(Invitation)
        .where(
            Invitation.property_id == property_id,
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
            Invitation.expires_at > datetime.now(UTC),
        )
        .order_by(Invitation.created_at.desc(), Invitation.id.desc())
    )
    return list(result)


async def revoke_invitation(session: AsyncSession, actor: Membership, invitation_id: int) -> None:
    """Revoke an open invite of the actor's property. Revoking twice is a no-op."""
    invitation = await session.scalar(
        select(Invitation)
        .where(
            # Both: an id alone would let a Manager of hotel A revoke hotel
            # B's invite through A's URL.
            Invitation.property_id == actor.property_id,
            Invitation.id == invitation_id,
        )
        .with_for_update()
    )
    if invitation is None:
        raise InvitationNotFoundError
    # Same rule as removing a member: only invites for roles below yours.
    if invitation.role not in assignable_roles(actor.role):
        raise RoleNotAssignableError
    if invitation.accepted_at is not None:
        raise InvitationUsedError
    if invitation.revoked_at is None:
        invitation.revoked_at = datetime.now(UTC)
        await session.commit()
