from datetime import datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, DateTime, Identity, Integer, Numeric, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Property(Base):
    __tablename__ = "properties"
    __table_args__ = (
        CheckConstraint("min_nights >= 1", name="min_nights_positive"),
        CheckConstraint("max_nights >= min_nights", name="max_nights_gte_min_nights"),
        CheckConstraint("max_guests_per_booking >= 1", name="max_guests_positive"),
        CheckConstraint("breakfast_price >= 0", name="breakfast_price_non_negative"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    # IANA name, e.g. "Europe/Berlin". Validated in the schema with zoneinfo;
    # a CHECK can't query pg_timezone_names.
    timezone: Mapped[str] = mapped_column(String(64), server_default="UTC")
    min_nights: Mapped[int] = mapped_column(Integer, server_default=text("1"))
    max_nights: Mapped[int] = mapped_column(Integer, server_default=text("30"))
    max_guests_per_booking: Mapped[int] = mapped_column(Integer, server_default=text("4"))
    breakfast_price: Mapped[Decimal] = mapped_column(Numeric(10, 2), server_default=text("0"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
