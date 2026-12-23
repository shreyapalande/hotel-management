from pydantic import BaseModel, ConfigDict, Field


class PageParams(BaseModel):
    model_config = ConfigDict(extra="forbid")
    page: int = Field(1, ge=1, le=10_000)
    page_size: int = Field(20, ge=1, le=100)


class Page[T](BaseModel):
    items: list[T]
    total: int
    page: int
    page_size: int
