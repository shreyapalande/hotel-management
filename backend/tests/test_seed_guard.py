"""The seed script's guard (the one line that keeps demo accounts off the live
database). Called directly; nothing connects."""

from types import SimpleNamespace

import pytest

from scripts import seed
from scripts.seed import require_local_database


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


@pytest.mark.parametrize("args", [[], ["--reset"]], ids=["seed", "reset"])
async def test_a_remote_database_is_refused_before_anything_connects(
    args: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    engines: list[str] = []

    def no_engine(url: str) -> None:
        engines.append(url)
        raise AssertionError("an engine was made for a remote database")

    remote = SimpleNamespace(database_url="postgresql+asyncpg://u:p@example.com/hotel")
    monkeypatch.setattr(seed, "get_settings", lambda: remote)
    monkeypatch.setattr(seed, "make_engine", no_engine)

    with pytest.raises(SystemExit, match="not local"):
        await seed.main(args)
    assert engines == []
