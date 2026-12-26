from datetime import datetime, time
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Identity,
    Integer,
    Numeric,
    String,
    Time,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Property(Base):
    __tablename__ = "properties"
    __table_args__ = (
        CheckConstraint("min_nights >= 1", name="min_nights_positive"),
        CheckConstraint("max_nights >= min_nights", name="max_nights_gte_min_nights"),
        CheckConstraint("max_guests_per_booking >= 1", name="max_guests_positive"),
        CheckConstraint("breakfast_price >= 0", name="breakfast_price_non_negative"),
        # Leaves time to clean the cabin between two guests on the same day.
        CheckConstraint("check_out_time <= check_in_time", name="check_out_time_lte_check_in_time"),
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
    # The hotel's local time. Shown to people, never enforced.
    check_in_time: Mapped[time] = mapped_column(Time, server_default=text("'15:00'"))
    check_out_time: Mapped[time] = mapped_column(Time, server_default=text("'11:00'"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
