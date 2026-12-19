from app.models.base import Base
from app.models.user import User

# Import every model here so Alembic autogenerate sees its table.

__all__ = ["Base", "User"]
