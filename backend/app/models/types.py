from sqlalchemy import Enum

from app.core.permissions import Role

# Shared by memberships and invitations so the two can't drift apart.
# VARCHAR + CHECK instead of a native PG enum: adding a role later is a
# constraint change, not an ALTER TYPE. values_callable stores the values
# ("front_desk"), not the member names ("FRONT_DESK").
role_type = Enum(
    Role,
    native_enum=False,
    create_constraint=True,
    values_callable=lambda e: [m.value for m in e],
    length=20,
    name="role",
)
