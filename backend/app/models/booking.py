from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Computed,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    Integer,
    Numeric,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import DATERANGE, ExcludeConstraint, Range
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.cabin import Cabin
from app.models.guest import Guest


class BookingStatus(StrEnum):
    UNCONFIRMED = "unconfirmed"
    CHECKED_IN = "checked_in"
    CHECKED_OUT = "checked_out"
    CANCELLED = "cancelled"


# The statuses that keep a cabin taken for the booking's dates. Queries use this;
# ex_bookings_no_overlap below repeats it in SQL, and changing that takes a
# hand-written migration.
HOLDS_CABIN = (BookingStatus.UNCONFIRMED, BookingStatus.CHECKED_IN)


# VARCHAR + CHECK, like role_type: a new status later is a constraint change,
# not an ALTER TYPE. The CHECK is named ck_bookings_status.
status_type = Enum(
    BookingStatus,
    native_enum=False,
    create_constraint=True,
    values_callable=lambda e: [m.value for m in e],
    length=20,
    name="status",
)


class Booking(Base):
    __tablename__ = "bookings"
    __table_args__ = (
        # Same day in and out is rejected here. Check-out *before* check-in
        # fails earlier, while Postgres builds `stay`, with a different error.
        CheckConstraint("check_out > check_in", name="check_out_after_check_in"),
        CheckConstraint("num_guests >= 1", name="num_guests_positive"),
        # One CHECK per price, so the name says which one fired. No CHECK on
        # total_price >= 0: these two plus the sum below already imply it.
        CheckConstraint("cabin_price >= 0", name="cabin_price_non_negative"),
        CheckConstraint("extras_price >= 0", name="extras_price_non_negative"),
        CheckConstraint("total_price = cabin_price + extras_price", name="total_price_is_sum"),
        # Composite FKs that share property_id: the cabin and the guest must
        # both belong to the booking's property. NO ACTION (the default), not
        # CASCADE: a cabin or guest with bookings can't be deleted, but a
        # property delete still works, because NO ACTION is checked at the end
        # of the statement, after properties' CASCADE has removed the bookings.
        ForeignKeyConstraint(["cabin_id", "property_id"], ["cabins.id", "cabins.property_id"]),
        ForeignKeyConstraint(["guest_id", "property_id"], ["guests.id", "guests.property_id"]),
        # The final guard against double booking: no two bookings that hold the
        # cabin (HOLDS_CABIN) may share a night. A checked-out stay doesn't, so
        # the nights left after an early departure can be sold again. Needs
        # the btree_gist extension (for `cabin_id WITH =`), created by hand in
        # the migration. Its gist index starts with cabin_id, so cabin_id needs
        # no index of its own.
        # Alembic doesn't notice later changes to the WHERE clause: write any
        # such migration by hand.
        ExcludeConstraint(
            ("cabin_id", "="),
            ("stay", "&&"),
            name="ex_bookings_no_overlap",
            using="gist",
            where=text("status IN ('unconfirmed', 'checked_in')"),
        ),
        # One checked-in guest per cabin, whatever the dates: the rule above
        # compares booked dates, so it can't see a guest who stays too long.
        Index(
            "uq_bookings_cabin_checked_in",
            "cabin_id",
            unique=True,
            postgresql_where=text("status = 'checked_in'"),
        ),
        Index("ix_bookings_property_id_check_in", "property_id", "check_in"),
        Index("ix_bookings_property_id_status", "property_id", "status"),
    )
    # Fetch server-made values (updated_at's onupdate, the computed stay) with
    # RETURNING on UPDATE too, not only INSERT. Without it they are expired
    # after an update, and reading one lazy-loads: MissingGreenlet in async.
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    property_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("properties.id", ondelete="CASCADE")
    )
    cabin_id: Mapped[int] = mapped_column(Integer)
    # For "this guest's bookings".
    guest_id: Mapped[int] = mapped_column(Integer, index=True)
    # check_in is the arrival date; the "check in" action sets checked_in_at.
    check_in: Mapped[date] = mapped_column(Date)
    check_out: Mapped[date] = mapped_column(Date)
    # [check_in, check_out): the check-out day is free for the next guest.
    # Written by Postgres, never by the app.
    stay: Mapped[Range[date]] = mapped_column(
        DATERANGE, Computed("daterange(check_in, check_out, '[)')", persisted=True)
    )
    num_guests: Mapped[int] = mapped_column(Integer)
    status: Mapped[BookingStatus] = mapped_column(status_type, server_default=text("'unconfirmed'"))
    has_breakfast: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    # Copied from the cabin and property when booked, so later price changes
    # don't rewrite old bookings. Wider than a cabin's Numeric(10, 2) because
    # many nights add up. No server default: the service always sets them.
    # cabin_price is for the whole stay, not one night.
    cabin_price: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    extras_price: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    total_price: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    is_paid: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    # Length limit in the schema.
    notes: Mapped[str | None] = mapped_column(Text)
    # SET NULL like invited_by: deleting a user keeps their bookings.
    created_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL")
    )
    checked_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    checked_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # onupdate runs on ORM updates only; every write goes through the ORM.
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # viewonly: both joins use property_id, so two writable relationships
    # would both claim it. Code sets cabin_id and guest_id itself; these are
    # for reading (selectinload in lists).
    cabin: Mapped[Cabin] = relationship(viewonly=True)
    guest: Mapped[Guest] = relationship(viewonly=True)
