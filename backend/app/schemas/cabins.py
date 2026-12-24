from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.schemas.pagination import PageParams
from app.schemas.properties import Price

# 100 and 2048 = the column lengths in the cabins table.
CabinName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Capacity = Annotated[int, Field(ge=1, le=50)]
ImageUrl = Annotated[str, StringConstraints(max_length=2048, pattern=r"^https://")]

# A Literal, so an unknown sort is a 422 before the service sees it.
CabinSort = Literal["name", "-name", "price", "-price", "capacity", "-capacity"]


class CabinListParams(PageParams):
    sort: CabinSort = "name"
    status: Literal["active", "archived", "all"] = "active"
    has_discount: bool | None = None


class CabinCreate(BaseModel):
    """Whether discount <= regular_price is checked by the service, so create
    and update report it with the same error code."""

    # A misspelled field ("regular_prize") is a 422, not silently ignored.
    model_config = ConfigDict(extra="forbid")

    name: CabinName
    max_capacity: Capacity
    regular_price: Price
    discount: Price = Decimal("0")
    image_url: ImageUrl | None = None


class CabinUpdate(BaseModel):
    """PATCH body: send only the fields to change. Whether discount <=
    regular_price is checked by the service, against the merged values."""

    # A misspelled field would otherwise give 200 and change nothing.
    model_config = ConfigDict(extra="forbid")

    name: CabinName | None = None
    max_capacity: Capacity | None = None
    regular_price: Price | None = None
    discount: Price | None = None
    image_url: ImageUrl | None = None  # null removes the photo

    @field_validator("name", "max_capacity", "regular_price", "discount")
    @classmethod
    def _no_explicit_null(cls, value: object) -> object:
        # Same rule as PropertySettingsUpdate: an explicit null would survive
        # exclude_unset and hit a NOT NULL column (a 500). Not image_url.
        if value is None:
            raise ValueError("Cannot be null; leave the field out to keep its value")
        return value


class CabinResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    max_capacity: int
    regular_price: Decimal  # JSON: a string such as "120.50", which is exact
    discount: Decimal
    image_url: str | None
    archived_at: datetime | None
    created_at: datetime
