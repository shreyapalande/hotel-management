"""The database rules on bookings.

Same pattern as test_models_cabins_guests.py: each write that should fail runs
inside begin_nested() (a SAVEPOINT), so the session stays usable, and each
test checks the constraint name, so the right rule is what fired.

These test the table, not the service: make_booking writes rows directly, so
past dates, capacity and pricing rules don't apply here.
"""

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Booking, BookingStatus, Cabin, Guest, Property
from tests.factories import make_booking, make_cabin, make_guest, make_property, make_user


@pytest.fixture
async def prop(db_session: AsyncSession) -> Property:
    owner = await make_user(db_session, "owner@example.com")
    return await make_property(db_session, owner, "Lakeside Lodge")


@pytest.fixture
async def other_prop(db_session: AsyncSession) -> Property:
    owner = await make_user(db_session, "other@example.com")
    return await make_property(db_session, owner, "Other Hotel")


@pytest.fixture
async def cabin(db_session: AsyncSession, prop: Property) -> Cabin:
    return await make_cabin(db_session, prop, "Cabin 1")


@pytest.fixture
async def guest(db_session: AsyncSession, prop: Property) -> Guest:
    return await make_guest(db_session, prop, "Ann Lee")


# --- overlap (ex_bookings_no_overlap) ---


@pytest.mark.parametrize(
    ("check_in", "check_out"),
    [
        (date(2027, 3, 12), date(2027, 3, 14)),  # shares the night of the 12th
        (date(2027, 3, 8), date(2027, 3, 11)),  # shares the night of the 10th
        (date(2027, 3, 9), date(2027, 3, 14)),
        (date(2027, 3, 11), date(2027, 3, 12)),
        (date(2027, 3, 10), date(2027, 3, 13)),
    ],
    ids=["starts-inside", "ends-inside", "contains", "contained", "identical"],
)
async def test_overlapping_stays_in_one_cabin_are_rejected(
    db_session: AsyncSession, cabin: Cabin, guest: Guest, check_in: date, check_out: date
) -> None:
    # The existing stay: nights of the 10th, 11th and 12th.
    await make_booking(
        db_session, cabin, guest, check_in=date(2027, 3, 10), check_out=date(2027, 3, 13)
    )

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_booking(db_session, cabin, guest, check_in=check_in, check_out=check_out)
    assert "ex_bookings_no_overlap" in str(exc.value)


async def test_back_to_back_stays_are_allowed(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    # Ann leaves on the 10th, Bob arrives on the 10th: '[)' leaves the
    # check-out day free for the next guest.
    await make_booking(
        db_session, cabin, guest, check_in=date(2027, 3, 8), check_out=date(2027, 3, 10)
    )
    booking = await make_booking(
        db_session, cabin, guest, check_in=date(2027, 3, 10), check_out=date(2027, 3, 12)
    )
    assert booking.id is not None


async def test_overlap_with_a_cancelled_booking_is_allowed(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    # The constraint's WHERE skips cancelled rows, so a cancellation frees
    # the dates. Same dates on purpose: the strongest possible overlap.
    await make_booking(db_session, cabin, guest, status=BookingStatus.CANCELLED)
    booking = await make_booking(db_session, cabin, guest)
    assert booking.id is not None


async def test_overlap_with_a_checked_out_booking_is_allowed(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    # Ann left early: the nights she didn't use can be sold again.
    await make_booking(db_session, cabin, guest, status=BookingStatus.CHECKED_OUT)
    booking = await make_booking(db_session, cabin, guest)
    assert booking.id is not None


async def test_overlap_with_a_checked_in_booking_is_rejected(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    await make_booking(db_session, cabin, guest, status=BookingStatus.CHECKED_IN)

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_booking(db_session, cabin, guest)
    assert "ex_bookings_no_overlap" in str(exc.value)


async def test_same_dates_in_another_cabin_are_allowed(
    db_session: AsyncSession, prop: Property, cabin: Cabin, guest: Guest
) -> None:
    other_cabin = await make_cabin(db_session, prop, "Cabin 2")
    await make_booking(db_session, cabin, guest)
    booking = await make_booking(db_session, other_cabin, guest)
    assert booking.id is not None


async def test_reactivating_a_cancelled_booking_into_a_clash_is_rejected(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    # The constraint guards UPDATEs too, not only INSERTs.
    cancelled = await make_booking(db_session, cabin, guest, status=BookingStatus.CANCELLED)
    await make_booking(db_session, cabin, guest)

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            cancelled.status = BookingStatus.UNCONFIRMED
            await db_session.flush()
    assert "ex_bookings_no_overlap" in str(exc.value)


async def test_a_checked_out_stay_cannot_return_once_its_dates_are_booked_again(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    # An UPDATE brings the old stay back under the rule. The new booking is
    # unconfirmed, so only the overlap rule can refuse, not the checked-in index.
    left = await make_booking(db_session, cabin, guest, status=BookingStatus.CHECKED_OUT)
    await make_booking(db_session, cabin, guest)

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            left.status = BookingStatus.CHECKED_IN
            await db_session.flush()
    assert "ex_bookings_no_overlap" in str(exc.value)


# --- one guest per cabin (uq_bookings_cabin_checked_in) ---


async def test_second_checked_in_booking_in_one_cabin_is_rejected(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    # Back to back, so the overlap rule is satisfied: Ann should have left on
    # the 10th but is still in the cabin when Bob arrives.
    await make_booking(
        db_session,
        cabin,
        guest,
        check_in=date(2027, 3, 8),
        check_out=date(2027, 3, 10),
        status=BookingStatus.CHECKED_IN,
    )
    bob = await make_booking(
        db_session, cabin, guest, check_in=date(2027, 3, 10), check_out=date(2027, 3, 12)
    )

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            bob.status = BookingStatus.CHECKED_IN
            await db_session.flush()
    assert "uq_bookings_cabin_checked_in" in str(exc.value)


async def test_checked_in_bookings_in_two_cabins_are_allowed(
    db_session: AsyncSession, prop: Property, cabin: Cabin, guest: Guest
) -> None:
    other_cabin = await make_cabin(db_session, prop, "Cabin 2")
    await make_booking(db_session, cabin, guest, status=BookingStatus.CHECKED_IN)
    booking = await make_booking(db_session, other_cabin, guest, status=BookingStatus.CHECKED_IN)
    assert booking.id is not None


# --- same hotel (composite foreign keys) ---


async def test_guest_from_another_property_is_rejected(
    db_session: AsyncSession, cabin: Cabin, other_prop: Property
) -> None:
    outsider = await make_guest(db_session, other_prop, "Bob Other")

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            # property_id comes from the cabin, so the guest is the odd one out.
            await make_booking(db_session, cabin, outsider)
    assert "fk_bookings_guest_id_property_id_guests" in str(exc.value)


async def test_cabin_from_another_property_is_rejected(
    db_session: AsyncSession, cabin: Cabin, other_prop: Property
) -> None:
    other_guest = await make_guest(db_session, other_prop, "Bob Other")

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            # The booking and its guest belong to other_prop; the cabin doesn't.
            await make_booking(db_session, cabin, other_guest, prop=other_prop)
    assert "fk_bookings_cabin_id_property_id_cabins" in str(exc.value)


# --- values (CHECKs) ---


async def test_check_out_on_check_in_day_is_rejected(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    # The same day, not an earlier one: with check-out *before* check-in,
    # Postgres fails earlier, while building `stay`, with a different error.
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_booking(
                db_session, cabin, guest, check_in=date(2027, 3, 10), check_out=date(2027, 3, 10)
            )
    assert "ck_bookings_check_out_after_check_in" in str(exc.value)


async def test_zero_guests_is_rejected(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_booking(db_session, cabin, guest, num_guests=0)
    assert "ck_bookings_num_guests_positive" in str(exc.value)


@pytest.mark.parametrize(
    ("cabin_price", "extras_price", "constraint"),
    [
        # The other price makes the total 0, so the sum still adds up and
        # only the named CHECK fails.
        (Decimal("-10.00"), Decimal("10.00"), "ck_bookings_cabin_price_non_negative"),
        (Decimal("10.00"), Decimal("-10.00"), "ck_bookings_extras_price_non_negative"),
    ],
)
async def test_negative_part_price_is_rejected(
    db_session: AsyncSession,
    cabin: Cabin,
    guest: Guest,
    cabin_price: Decimal,
    extras_price: Decimal,
    constraint: str,
) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_booking(
                db_session, cabin, guest, cabin_price=cabin_price, extras_price=extras_price
            )
    assert constraint in str(exc.value)


async def test_total_that_does_not_add_up_is_rejected(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await make_booking(
                db_session,
                cabin,
                guest,
                cabin_price=Decimal("200.00"),
                extras_price=Decimal("30.00"),
                total_price=Decimal("200.00"),
            )
    assert "ck_bookings_total_price_is_sum" in str(exc.value)


async def test_unknown_status_is_rejected_by_check(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    booking = await make_booking(db_session, cabin, guest)

    # Raw SQL on purpose: through the ORM, Enum(BookingStatus) refuses an
    # unknown value in Python before any SQL is sent.
    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await db_session.execute(
                text("UPDATE bookings SET status = 'vip' WHERE id = :id"), {"id": booking.id}
            )
    assert "ck_bookings_status" in str(exc.value)


# --- stored values and deletes ---


async def test_defaults_and_stay_are_loaded_after_flush(
    db_session: AsyncSession, prop: Property, cabin: Cabin, guest: Guest
) -> None:
    # Not make_booking: it always sends a status, so the default never runs.
    booking = Booking(
        property_id=prop.id,
        cabin_id=cabin.id,
        guest_id=guest.id,
        check_in=date(2027, 3, 10),
        check_out=date(2027, 3, 12),
        num_guests=1,
        cabin_price=Decimal("200.00"),
        extras_price=Decimal("0.00"),
        total_price=Decimal("200.00"),
    )
    db_session.add(booking)
    await db_session.flush()

    assert booking.stay == Range(date(2027, 3, 10), date(2027, 3, 12), bounds="[)")
    assert booking.status == BookingStatus.UNCONFIRMED
    assert booking.has_breakfast is False
    assert booking.is_paid is False
    assert booking.notes is None
    assert booking.created_by is None
    assert booking.created_at is not None
    assert booking.updated_at is not None


async def test_server_values_are_loaded_after_update(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    # Guards eager_defaults: without it, an UPDATE expires updated_at and
    # stay, and reading them lazy-loads, which raises MissingGreenlet here.
    booking = await make_booking(
        db_session, cabin, guest, check_in=date(2027, 3, 10), check_out=date(2027, 3, 12)
    )

    booking.status = BookingStatus.CHECKED_IN
    await db_session.flush()

    # Only that they load, not that updated_at moved: now() is the start of
    # the transaction, and the whole test runs in one.
    assert booking.updated_at is not None
    assert booking.stay == Range(date(2027, 3, 10), date(2027, 3, 12), bounds="[)")


async def test_cabin_with_a_booking_cannot_be_deleted(
    db_session: AsyncSession, cabin: Cabin, guest: Guest
) -> None:
    # Cabins are archived, never deleted; the FK holds even if code tries.
    await make_booking(db_session, cabin, guest)

    with pytest.raises(IntegrityError) as exc:
        async with db_session.begin_nested():
            await db_session.execute(delete(Cabin).where(Cabin.id == cabin.id))
    assert "fk_bookings_cabin_id_property_id_cabins" in str(exc.value)


async def test_deleting_a_property_removes_its_bookings(
    db_session: AsyncSession, prop: Property, cabin: Cabin, guest: Guest
) -> None:
    # The composite FKs are NO ACTION, checked at the end of the statement,
    # after the CASCADE from properties has removed the bookings too. So they
    # don't block a property delete (week 6).
    await make_booking(db_session, cabin, guest)

    await db_session.execute(delete(Property).where(Property.id == prop.id))

    remaining = await db_session.scalar(
        select(func.count()).select_from(Booking).where(Booking.property_id == prop.id)
    )
    assert remaining == 0
