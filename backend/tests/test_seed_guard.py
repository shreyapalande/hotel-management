"""The seed script's guard: the one line that keeps demo accounts off the live
database. Called directly; nothing connects."""

import pytest

from scripts.seed import generate, require_local_database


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
