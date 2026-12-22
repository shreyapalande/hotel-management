from datetime import datetime

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.permissions import Role
from app.models.base import Base
from app.models.types import role_type


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (
        # Starts with user_id, so it also serves "my properties".
        UniqueConstraint("user_id", "property_id"),
        # At most one owner per property. Named explicitly: the convention
        # would give ix_memberships_property_id, which the plain index uses.
        Index(
            "uq_memberships_one_owner",
            "property_id",
            unique=True,
            postgresql_where=text("role = 'owner'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"))
    # Own index for the team list (property_id is 2nd in the unique above).
    property_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("properties.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[Role] = mapped_column(role_type)
    # Who invited them. NULL for the Owner, and kept (as NULL) if the inviter
    # is deleted, so the membership survives.
    invited_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
