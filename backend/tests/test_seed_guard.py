"""The seed script's guard (the one line that keeps demo accounts off the live
database) and the shape of its generated data. Called directly; nothing connects."""

import pytest

from scripts.seed import BookingSeed, generate, require_local_database


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+asyncpg://u:p@localhost:5432/hotel",
        "postgresql+asyncpg://u:p@127.0.0.1/hotel",
        "postgresql+asyncpg://u:p@[::1]:5432/hotel",
    ],
    ids=["localhost", "ipv4", "ipv6"],
)
def test_local_hosts_are_allowed(url: str) -> None:
    require_local_database(url)  # no exception


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+asyncpg://u:p@example.com/hotel",
        "postgresql+asyncpg://u:p@ep-cool-name-123456.eu-central-1.aws.neon.tech/hotel",
        "postgresql+asyncpg://u:p@localhost.example.com/hotel",
        "postgresql+asyncpg://u:p@/hotel",  # no host: asyncpg would read PGHOST
        # The asyncpg dialect connects to the query's host, not to localhost.
        "postgresql+asyncpg://u:p@localhost/hotel?host=example.com",
        "postgresql+asyncpg://u:p@/hotel?host=localhost",
    ],
    ids=["remote", "neon", "lookalike", "no host", "query host", "query host only"],
)
def test_anything_else_is_refused(url: str) -> None:
    with pytest.raises(SystemExit):
        require_local_database(url)


def test_refusal_never_shows_the_password() -> None:
    with pytest.raises(SystemExit) as exc:
        require_local_database("postgresql+asyncpg://u:s3cret@example.com/hotel")
    assert "s3cret" not in str(exc.value)
    assert "example.com" not in str(exc.value)


def test_data_is_the_same_on_every_run() -> None:
    assert generate() == generate()


def test_data_has_the_shape_the_guide_asks_for() -> None:
    data = generate()
    assert len(data.main_cabins) == 12
    assert sum(c.archived for c in data.main_cabins) == 2
    assert sum(c.data.discount > 0 for c in data.main_cabins) == 4
    assert len(data.main_guests) == 45
    assert 0 < sum(g.email is None for g in data.main_guests) < 10
    emails = [g.email for g in data.main_guests if g.email is not None]
    assert len(emails) == len(set(emails))  # no clash with the unique constraint


# --- bookings (still no database: a bad plan is caught before it gets there) ---


def _nights(b: BookingSeed) -> set[int]:
    """The nights a stay occupies, as day offsets: check-out day not included."""
    return set(range(b.start, b.start + b.nights))


def test_bookings_obey_the_rules() -> None:
    data = generate()
    capacity = {c.data.name: c.data.max_capacity for c in data.main_cabins if not c.archived}
    plan = data.main_bookings

    assert 35 <= len(plan) <= 45
    assert len({b.key for b in plan}) == len(plan)
    for b in plan:
        assert b.cabin in capacity, f"{b.key}: archived or unknown cabin"
        assert 0 <= b.start and b.start + b.nights <= 60, b.key
        assert 1 <= b.nights <= 30, b.key  # the property's default min/max nights
        assert 1 <= b.num_guests <= min(4, capacity[b.cabin]), b.key
        assert 0 <= b.guest < len(data.main_guests), b.key
    assert 3 <= sum(b.cancelled for b in plan) <= 5


def test_active_stays_in_one_cabin_never_overlap() -> None:
    # Cancelled stays are left out: one of them is rebooked on purpose.
    active = [b for b in generate().main_bookings if not b.cancelled]
    for i, a in enumerate(active):
        for b in active[i + 1 :]:
            if a.cabin == b.cabin:
                assert not _nights(a) & _nights(b), f"{a.key} and {b.key} overlap"


def test_exactly_one_cancelled_stay_is_rebooked_after_it() -> None:
    plan = generate().main_bookings
    pairs = [
        (i, j)
        for i, a in enumerate(plan)
        if a.cancelled
        for j, b in enumerate(plan)
        if not b.cancelled and (b.cabin, b.start, b.nights) == (a.cabin, a.start, a.nights)
    ]

    assert len(pairs) == 1
    i, j = pairs[0]
    assert i < j  # created and cancelled before its replacement is created
    assert plan[i].guest != plan[j].guest


def test_there_are_back_to_back_stays_and_a_full_week() -> None:
    active = [b for b in generate().main_bookings if not b.cancelled]
    assert any(a.cabin == b.cabin and a.start + a.nights == b.start for a in active for b in active)
    by_cabin: dict[str, set[int]] = {}
    for b in active:
        by_cabin.setdefault(b.cabin, set()).update(_nights(b))
    # Seven nights in a row, from today, in one cabin.
    assert any(set(range(7)) <= nights for nights in by_cabin.values())
