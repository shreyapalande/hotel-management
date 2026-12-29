"""The demo hotel: who can log in, when it is rebuilt, and above all what a
rebuild leaves alone. Races and rollbacks use real commits."""

import asyncio
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import event, func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.api.auth import REFRESH_COOKIE
from app.config import get_settings
from app.core.dates import today_in
from app.core.permissions import Role
from app.models import (
    Booking,
    BookingStatus,
    Cabin,
    Guest,
    Invitation,
    Membership,
    Property,
    RefreshToken,
    User,
)
from app.models.base import Base
from app.schemas.bookings import BookingCreate
from app.services import bookings, demo
from app.services.cabins import CabinNotFoundError
from app.services.demo_plan import build_plan
from tests.factories import (
    add_member,
    auth_headers,
    make_booking,
    make_cabin,
    make_guest,
    make_invitation,
    make_property,
    make_user,
)
from tests.locks import wait_for_blocked

DEMO = "/api/v1/auth/demo"
REFRESH = "/api/v1/auth/refresh"
Sessions = async_sessionmaker[AsyncSession]


@pytest.fixture
def demo_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "demo_enabled", True)


async def _hotel(db: AsyncSession) -> Property:
    stmt = select(Property).where(Property.demo_built_on.is_not(None))
    return (await db.scalars(stmt.execution_options(populate_existing=True))).one()


async def _demo_user(db: AsyncSession, role: Role) -> User:
    return (await db.scalars(select(User).where(User.email == demo.DEMO_USERS[role][0]))).one()


async def _make_old(db: AsyncSession) -> None:
    """As if the demo hotel was built yesterday."""
    await db.execute(
        update(Property)
        .where(Property.demo_built_on.is_not(None))
        .values(demo_built_on=today_in("UTC") - timedelta(days=1))
    )
    await db.commit()


async def _booking_ids(db: AsyncSession, hotel_id: int) -> set[int]:
    return set(await db.scalars(select(Booking.id).where(Booking.property_id == hotel_id)))


async def _everything_but_the_demo(db: AsyncSession) -> dict[str, list[Any]]:
    """Every column of every row in every table that isn't the demo's."""
    demo_hotels = select(Property.id).where(Property.demo_built_on.is_not(None))
    demo_users = select(User.id).where(User.is_demo)
    rows: dict[str, list[Any]] = {}
    for table in Base.metadata.sorted_tables:
        stmt = select(table).order_by(table.c.id)
        if table.name == "properties":
            stmt = stmt.where(table.c.id.not_in(demo_hotels))
        elif table.name == "users":
            stmt = stmt.where(table.c.id.not_in(demo_users))
        elif table.name == "refresh_tokens":
            stmt = stmt.where(table.c.user_id.not_in(demo_users))
        else:
            stmt = stmt.where(table.c.property_id.not_in(demo_hotels))
        rows[table.name] = list((await db.execute(stmt)).all())
    return rows


async def _login(client: AsyncClient, role: str = "front_desk") -> Response:
    return await client.post(DEMO, json={"role": role})


def _bearer(response: Response) -> dict[str, str]:
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


# --- logging in ---


async def test_off_by_default(client: AsyncClient, db_session: AsyncSession) -> None:
    assert (await client.get(DEMO)).json() == {"enabled": False}
    response = await _login(client)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "DEMO_NOT_AVAILABLE"
    assert await db_session.scalar(select(func.count()).select_from(User)) == 0


@pytest.mark.usefixtures("demo_on")
async def test_each_role_logs_in_and_every_page_with_emails_works(client: AsyncClient) -> None:
    assert (await client.get(DEMO)).json() == {"enabled": True}
    hotel_ids = set()
    for role in Role:
        headers = _bearer(await _login(client, role.value))
        # Answers with the .invalid addresses: EmailStr would refuse them.
        me = await client.get("/api/v1/users/me", headers=headers)
        assert me.status_code == 200, me.text
        assert (me.json()["email"], me.json()["is_demo"]) == (demo.DEMO_USERS[role][0], True)
        [prop] = (await client.get("/api/v1/properties", headers=headers)).json()
        assert prop["role"] == role.value
        hotel_ids.add(prop["id"])
        team = await client.get(f"/api/v1/properties/{prop['id']}/members", headers=headers)
        assert team.status_code == 200, team.text
        assert {(m["email"], m["role"]) for m in team.json()} == {
            (email, r.value) for r, (email, _) in demo.DEMO_USERS.items()
        }
    assert len(hotel_ids) == 1


@pytest.mark.usefixtures("demo_on")
async def test_nobody_can_register_invite_or_log_in_with_a_demo_address(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _login(client)
    owner = await make_user(db_session, "real@example.com")
    real = await make_property(db_session, owner)
    await db_session.commit()
    email = demo.DEMO_USERS[Role.FRONT_DESK][0]
    for url, body, headers in (
        ("/api/v1/auth/register", {"password": "long enough 1", "full_name": "X"}, {}),
        ("/api/v1/auth/login", {"password": "long enough 1"}, {}),
        (f"/api/v1/properties/{real.id}/invitations", {"role": "viewer"}, auth_headers(owner)),
    ):
        response = await client.post(url, json={"email": email} | body, headers=headers)
        assert response.status_code == 422, url
        assert "email" in response.json()["error"]["fields"], url


@pytest.mark.usefixtures("demo_on")
async def test_demo_users_cannot_create_properties(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = _bearer(await _login(client, "owner"))
    response = await client.post("/api/v1/properties", json={"name": "Mine"}, headers=headers)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "DEMO_NOT_ALLOWED"
    assert await db_session.scalar(select(func.count()).select_from(Property)) == 1


@pytest.mark.usefixtures("demo_on")
async def test_a_removed_or_demoted_demo_user_is_put_back_without_a_rebuild(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = _bearer(await _login(client, "owner"))
    hotel = await _hotel(db_session)
    before = await _booking_ids(db_session, hotel.id)
    front_desk = await _demo_user(db_session, Role.FRONT_DESK)
    manager = await _demo_user(db_session, Role.MANAGER)
    url = f"/api/v1/properties/{hotel.id}/members"
    assert (await client.delete(f"{url}/{front_desk.id}", headers=headers)).status_code == 204
    response = await client.patch(f"{url}/{manager.id}", json={"role": "viewer"}, headers=headers)
    assert response.status_code == 200

    headers = _bearer(await _login(client))

    team = (await client.get(url, headers=headers)).json()
    assert {m["role"] for m in team} == {r.value for r in Role}
    assert await _booking_ids(db_session, hotel.id) == before


# --- the shared sessions ---


async def _refresh(client: AsyncClient, token: str) -> Response:
    return await client.post(REFRESH, headers={"Cookie": f"{REFRESH_COOKIE}={token}"})


@pytest.mark.usefixtures("demo_on")
async def test_a_reused_token_does_not_log_out_the_other_visitors(client: AsyncClient) -> None:
    first = (await _login(client)).cookies[REFRESH_COOKIE]
    other_visitor = (await _login(client)).cookies[REFRESH_COOKIE]
    assert (await _refresh(client, first)).status_code == 200

    assert (await _refresh(client, first)).status_code == 401  # used before

    assert (await _refresh(client, other_visitor)).status_code == 200


async def test_switching_the_demo_off_ends_its_sessions_for_good(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "demo_enabled", True)
    token = (await _login(client)).cookies[REFRESH_COOKIE]
    registered = await client.post(
        "/api/v1/auth/register",
        json={"email": "ana@example.com", "password": "long enough 1", "full_name": "Ana"},
    )
    real_token = registered.cookies[REFRESH_COOKIE]

    monkeypatch.setattr(get_settings(), "demo_enabled", False)

    assert (await _refresh(client, token)).status_code == 401
    assert (await _refresh(client, real_token)).status_code == 200
    monkeypatch.setattr(get_settings(), "demo_enabled", True)
    assert (await _refresh(client, token)).status_code == 401


# --- what a rebuild saves ---


@pytest.mark.usefixtures("demo_on")
async def test_the_hotel_matches_the_plan(db_session: AsyncSession) -> None:
    await demo.log_in(db_session, Role.VIEWER)

    hotel = await _hotel(db_session)
    today = today_in("UTC")
    plan = build_plan(today)
    assert hotel.demo_built_on == today
    board = await bookings.list_today(db_session, hotel, today)
    assert (len(board.arrivals), len(board.departures), len(board.staying)) == (3, 2, 4)
    archived = await db_session.scalar(
        select(func.count()).select_from(Cabin).where(Cabin.archived_at.is_not(None))
    )
    assert archived == sum(c.archived for c in plan.main_cabins)

    rows = await db_session.execute(
        select(Booking, Cabin, Guest)
        .join(Cabin, Cabin.id == Booking.cabin_id)
        .join(Guest, Guest.id == Booking.guest_id)
        .order_by(Booking.id)
    )
    now = datetime.now(UTC)
    for planned, (b, cabin, guest) in zip(plan.main_bookings, rows, strict=True):
        assert (b.check_in, b.check_out, b.status, cabin.name, guest.full_name) == (
            planned.check_in,
            planned.check_out,
            planned.status,
            planned.cabin,
            plan.main_guests[planned.guest].full_name,
        )
        nights = (b.check_out - b.check_in).days
        assert b.cabin_price == (cabin.regular_price - cabin.discount) * nights
        breakfast = Decimal("15.00") * nights * b.num_guests if b.has_breakfast else 0
        assert b.extras_price == breakfast
        assert b.is_paid == (b.checked_in_at is not None)
        moments = [m for m in (b.created_at, b.checked_in_at, b.checked_out_at, now) if m]
        assert moments == sorted(moments)
        assert (b.checked_in_at.date() if b.checked_in_at else None) == planned.checked_in_on
        assert (b.checked_out_at.date() if b.checked_out_at else None) == planned.checked_out_on


@pytest.mark.usefixtures("demo_on")
async def test_rebuilt_on_a_new_day_or_without_arrivals_but_not_otherwise(
    db_session: AsyncSession,
) -> None:
    await demo.log_in(db_session, Role.OWNER)
    hotel = await _hotel(db_session)
    first = await _booking_ids(db_session, hotel.id)

    await demo.log_in(db_session, Role.VIEWER)
    assert await _booking_ids(db_session, hotel.id) == first

    await _make_old(db_session)
    await demo.log_in(db_session, Role.VIEWER)
    second = await _booking_ids(db_session, hotel.id)
    assert not second & first

    arrivals = (await bookings.list_today(db_session, hotel, today_in("UTC"))).arrivals
    for i, booking in enumerate(arrivals):
        assert await _booking_ids(db_session, hotel.id) == second, f"rebuilt after {i} arrivals"
        booking.status = BookingStatus.CANCELLED
        await db_session.commit()
        await demo.log_in(db_session, Role.VIEWER)
    assert not await _booking_ids(db_session, hotel.id) & second


@pytest.mark.usefixtures("demo_on")
async def test_a_rebuild_undoes_what_visitors_did_and_keeps_the_hotel_id(
    db_session: AsyncSession,
) -> None:
    await demo.log_in(db_session, Role.OWNER)
    hotel = await _hotel(db_session)
    hotel_id = hotel.id
    person = await make_user(db_session, "person@example.com")
    await add_member(db_session, hotel, person, Role.VIEWER)
    await make_invitation(db_session, hotel, "friend@example.com")
    cabin = await make_cabin(db_session, hotel, "Rude name")
    await make_booking(db_session, cabin, await make_guest(db_session, hotel, "Rude guest"))
    hotel.name, hotel.timezone = "Rude hotel", "Pacific/Auckland"
    hotel.min_nights, hotel.max_nights, hotel.max_guests_per_booking = 9, 9, 1
    hotel.breakfast_price = Decimal("999.00")
    hotel.check_in_time, hotel.check_out_time = time(23), time(22)
    await db_session.commit()
    await _make_old(db_session)

    await demo.log_in(db_session, Role.OWNER)

    hotel = await _hotel(db_session)
    assert hotel.id == hotel_id
    # Written out, not compared with demo.HOTEL: a field missing there must fail.
    assert (hotel.name, hotel.timezone) == ("Lakeside Lodge (demo)", "UTC")
    assert (hotel.min_nights, hotel.max_nights, hotel.max_guests_per_booking) == (1, 30, 4)
    assert hotel.breakfast_price == Decimal("15.00")
    assert (hotel.check_in_time, hotel.check_out_time) == (time(15), time(11))
    for model, count in ((Cabin, 12), (Guest, 45), (Invitation, 0), (Membership, 4)):
        assert await db_session.scalar(select(func.count()).select_from(model)) == count
    # Only the membership is gone, not the account.
    assert await db_session.get(User, person.id, populate_existing=True) is not None


# --- what a rebuild must never touch ---


@pytest.mark.usefixtures("demo_on")
async def test_a_rebuild_changes_nothing_outside_the_demo_hotel(db_session: AsyncSession) -> None:
    await demo.log_in(db_session, Role.OWNER)
    # A real hotel with the demo's name, and a row in every table.
    owner = await make_user(db_session, "real@example.com")
    real = await make_property(db_session, owner, str(demo.HOTEL["name"]))
    await add_member(db_session, real, await make_user(db_session, "b@example.com"), Role.VIEWER)
    await make_invitation(db_session, real, "c@example.com")
    cabin = await make_cabin(db_session, real, "Cedar")
    guest = await make_guest(db_session, real)
    today = today_in("UTC")
    for start, status in ((-9, "checked_out"), (-1, "checked_in"), (5, "unconfirmed")):
        await make_booking(
            db_session,
            cabin,
            guest,
            check_in=today + timedelta(days=start),
            check_out=today + timedelta(days=start + 2),
            status=BookingStatus(status),
            created_by=owner,
        )
    db_session.add(
        RefreshToken(
            user_id=owner.id, token_hash="a" * 64, expires_at=datetime.now(UTC) + timedelta(days=1)
        )
    )
    await db_session.commit()
    before = await _everything_but_the_demo(db_session)
    assert all(before.values()), "every table needs a real row, or the test proves nothing"
    old = await _booking_ids(db_session, (await _hotel(db_session)).id)
    await _make_old(db_session)

    await demo.log_in(db_session, Role.OWNER)

    assert not await _booking_ids(db_session, (await _hotel(db_session)).id) & old  # it ran
    assert await _everything_but_the_demo(db_session) == before


@pytest.mark.usefixtures("demo_on")
@pytest.mark.parametrize("built", ["yesterday", "today"])
@pytest.mark.parametrize("has_owner", [True, False], ids=["real owner", "no owner"])
async def test_a_marked_hotel_without_a_demo_owner_is_never_touched(
    built: str, has_owner: bool, db_session: AsyncSession
) -> None:
    """Even if demo_built_on is ever set on a real hotel by mistake."""
    owner = await make_user(db_session, "real@example.com")
    real = await make_property(db_session, owner)
    await make_booking(
        db_session,
        await make_cabin(db_session, real),
        await make_guest(db_session, real),
        # An arrival today, so "today" isn't rebuilt but only logged in to.
        check_in=today_in("UTC"),
        check_out=today_in("UTC") + timedelta(days=2),
    )
    if not has_owner:
        await db_session.execute(text("DELETE FROM memberships"))
    real.demo_built_on = today_in("UTC") - timedelta(days=built == "yesterday")
    await db_session.commit()
    tables = Base.metadata.sorted_tables
    before = [(await db_session.execute(select(t))).all() for t in tables]

    with pytest.raises(demo.NotADemoHotelError):
        await demo.log_in(db_session, Role.OWNER)

    # Before any rollback: nothing was even tried.
    assert [(await db_session.execute(select(t))).all() for t in tables] == before


async def test_only_one_hotel_can_be_the_demo_whatever_the_dates(db_session: AsyncSession) -> None:
    db_session.add_all([Property(name="Real 1"), Property(name="Real 2")])  # many NULLs are fine
    db_session.add(Property(name="Demo", demo_built_on=date(2027, 1, 1)))
    await db_session.flush()
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            db_session.add(Property(name="Second", demo_built_on=date(2027, 1, 2)))
            await db_session.flush()
    assert "uq_properties_one_demo" in str(exc.value)


# --- several visitors at once, and failures: real commits ---


@pytest.fixture
async def built(committing_sessions: Sessions, demo_on: None) -> AsyncIterator[Sessions]:
    """A demo hotel that is due for a rebuild."""
    async with committing_sessions() as session:
        await demo.log_in(session, Role.OWNER)
        await _make_old(session)
    yield committing_sessions


async def _log_in(sessions: Sessions, role: Role = Role.FRONT_DESK) -> None:
    async with sessions() as session:
        await demo.log_in(session, role)


@pytest.mark.usefixtures("demo_on")
@pytest.mark.parametrize("first_ever", [True, False], ids=["first ever", "new day"])
async def test_two_visitors_at_once_cause_one_rebuild(
    first_ever: bool,
    real_client: AsyncClient,
    committing_sessions: Sessions,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Through the real route. On a new day each request has already loaded the
    old hotel row, without a lock, when it starts to wait: the second one must
    read it again afterwards (populate_existing), or it rebuilds once more."""
    if not first_ever:
        await _log_in(committing_sessions)
        async with committing_sessions() as session:
            await _make_old(session)
    builds = 0

    def counted(today: date) -> Any:
        nonlocal builds
        builds += 1
        return build_plan(today)

    monkeypatch.setattr(demo, "build_plan", counted)
    async with committing_sessions() as holder:
        # Both have decided to rebuild before either can start.
        await holder.execute(select(func.pg_advisory_xact_lock(demo.REBUILD_LOCK)))
        async with asyncio.TaskGroup() as group:
            logins = [
                group.create_task(_login(real_client, role)) for role in ("front_desk", "viewer")
            ]
            await wait_for_blocked(committing_sessions, 2)
            await holder.commit()

    assert [login.result().status_code for login in logins] == [200, 200]
    assert builds == 1
    async with committing_sessions() as session:
        hotel = await _hotel(session)
        assert len(await _booking_ids(session, hotel.id)) == len(
            build_plan(today_in("UTC")).main_bookings
        )


async def test_a_booking_in_progress_finishes_first_and_a_later_one_gets_a_404(
    built: Sessions,
) -> None:
    async with built() as session:
        hotel = await _hotel(session)
        cabin = (await session.scalars(select(Cabin).where(Cabin.name == "Cedar"))).one()
        guest_id = await session.scalar(select(Guest.id).limit(1))
    assert guest_id is not None
    start = today_in("UTC") + timedelta(days=200)

    async def book() -> None:
        async with built() as session:
            data = BookingCreate(
                cabin_id=cabin.id,
                guest_id=guest_id,
                check_in=start,
                check_out=start + timedelta(days=1),
                num_guests=1,
            )
            user = await _demo_user(session, Role.FRONT_DESK)
            await bookings.create_booking(session, hotel, user.id, data, today_in("UTC"))

    async with built() as holder:
        # Halfway through create_booking: the cabin is locked, nothing inserted.
        await holder.execute(select(Cabin.id).where(Cabin.id == cabin.id).with_for_update())
        rebuilding = asyncio.create_task(_log_in(built))
        await wait_for_blocked(built, 1)
        later = asyncio.create_task(book())
        await wait_for_blocked(built, 2)
        # The insert needs the hotel row, which the rebuild has locked.
        guest = await holder.get_one(Guest, guest_id)
        await asyncio.wait_for(
            make_booking(holder, cabin, guest, check_in=start, check_out=start + timedelta(days=1)),
            timeout=5,
        )
        await holder.commit()

    await rebuilding
    with pytest.raises(CabinNotFoundError):
        await later
    async with built() as session:
        dates = select(func.max(Booking.check_in)).where(Booking.property_id == hotel.id)
        latest = await session.scalar(dates)
        assert latest is not None and latest < start  # rebuilt, that booking included


async def test_a_failed_rebuild_keeps_the_old_data_and_still_logs_in(built: Sessions) -> None:
    async with built() as session:
        await session.execute(update(Cabin).where(Cabin.name == "Cedar").values(name="Renamed"))
        await session.commit()
        hotel = await _hotel(session)
        before = await _booking_ids(session, hotel.id)
    async with built() as visitor:
        # Another visitor's new cabin, saved while the rebuild runs: the
        # rebuild couldn't see it, and now wants the same name.
        visitor.add(
            Cabin(
                property_id=hotel.id,
                name="Cedar",
                max_capacity=2,
                regular_price=Decimal(1),
                discount=Decimal(0),
            )
        )
        await visitor.flush()
        login = asyncio.create_task(_log_in(built))
        await wait_for_blocked(built, 1)
        await visitor.commit()
    await login  # no error

    async with built() as session:
        assert await _booking_ids(session, hotel.id) == before
        assert (await _hotel(session)).demo_built_on == hotel.demo_built_on
        members = await session.scalar(select(func.count()).select_from(Membership))
        assert members == 4
    await _log_in(built)  # and the next visitor gets the rebuild
    async with built() as session:
        assert not await _booking_ids(session, hotel.id) & before


@pytest.mark.usefixtures("demo_on")
async def test_a_failed_first_build_leaves_nothing_and_is_an_error(
    committing_sessions: Sessions,
) -> None:
    async with committing_sessions() as session:
        # A demo address on an account that isn't marked as demo is never used.
        await make_user(session, demo.DEMO_USERS[Role.OWNER][0])
        await session.commit()
    with pytest.raises(IntegrityError):
        await _log_in(committing_sessions)
    async with committing_sessions() as session:
        assert await session.scalar(select(func.count()).select_from(Property)) == 0
        assert await session.scalar(select(func.count()).select_from(User)) == 1


# --- the database is far from the app ---


@contextmanager
def _statements(engine: AsyncEngine) -> Iterator[list[str]]:
    seen: list[str] = []

    def record(conn: Any, cursor: Any, statement: str, *rest: Any) -> None:
        seen.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)


async def test_a_rebuild_takes_few_statements(built: Sessions, engine: AsyncEngine) -> None:
    async with built() as session:
        with _statements(engine) as seen:
            await demo.rebuild(session)
    inserts = [s for s in seen if s.startswith("INSERT")]
    assert len(inserts) == 4, inserts  # members, cabins, guests, bookings
    assert len(seen) <= 15, "\n".join(seen)


async def test_the_lock_ends_with_the_transaction(built: Sessions) -> None:
    """A session lock would stay on the connection, and behind Neon's pooler
    that connection goes to someone else."""
    held = text("SELECT count(*) FROM pg_locks WHERE locktype = 'advisory'")
    async with built() as session:
        await demo.rebuild(session)
        assert await session.scalar(held) == 0
