from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Guest(Base):
    __tablename__ = "guests"
    __table_args__ = (
        # NULL passes both CHECKs (a CHECK that yields NULL counts as passed),
        # so a guest without an email is fine.
        # The app lowercases emails; this stops Ann@x.com and ann@x.com from
        # both passing the unique constraint below.
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        # The app saves a blank email as NULL. Postgres allows many NULLs
        # under UNIQUE, but only one empty string.
        CheckConstraint("email <> ''", name="email_not_blank"),
        # Starts with property_id, so it also serves the guest list.
        UniqueConstraint("property_id", "email"),
        # Target of next week's composite foreign keys from bookings.
        UniqueConstraint("id", "property_id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    property_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("properties.id", ondelete="CASCADE")
    )
    full_name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str | None] = mapped_column(String(254))
    phone: Mapped[str | None] = mapped_column(String(50))
    nationality: Mapped[str | None] = mapped_column(String(100))
    # Length limit in the schema.
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
