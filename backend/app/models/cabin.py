from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Cabin(Base):
    __tablename__ = "cabins"
    __table_args__ = (
        CheckConstraint("max_capacity >= 1", name="max_capacity_positive"),
        CheckConstraint("regular_price >= 0", name="regular_price_non_negative"),
        # Two CHECKs, not one, so the name says which rule fired.
        CheckConstraint("discount >= 0", name="discount_non_negative"),
        CheckConstraint("discount <= regular_price", name="discount_lte_regular_price"),
        # Looks redundant (id is unique already): it is the target of next
        # week's composite foreign keys from bookings, which keep a booking's
        # cabin and guest in the same property.
        UniqueConstraint("id", "property_id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    property_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("properties.id", ondelete="CASCADE")
    )
    name: Mapped[str] = mapped_column(String(100))
    max_capacity: Mapped[int] = mapped_column(Integer)
    regular_price: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    discount: Mapped[Decimal] = mapped_column(Numeric(10, 2), server_default=text("0"))
    # https only, checked in the schema.
    image_url: Mapped[str | None] = mapped_column(String(2048))
    # Archive only, never delete: old bookings still point at the cabin.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# Case-insensitive names per property. Archived cabins keep their name
# reserved, so restore can never clash. Outside the class because it needs the
# column objects for lower(name). Named by hand: the naming convention needs
# column names, and lower(name) is an expression. Starts with property_id, so
# it also serves the cabin list.
Index(
    "uq_cabins_property_id_lower_name",
    Cabin.property_id,
    func.lower(Cabin.name),
    unique=True,
)
