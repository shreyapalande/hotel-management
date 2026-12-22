# Hotel management system

Staff dashboard for multi-property cabin rentals. Each staff member has a role per property (owner, manager, front desk, viewer) that decides what they can see and do there.

- `backend/`: FastAPI + SQLAlchemy (async) + PostgreSQL
- `frontend/`: React + TypeScript + Vite

## Prerequisites

- Python 3.12+ and [uv](https://docs.astral.sh/uv/)
- Node.js (current LTS)
- Docker Desktop

## Local database

1. Create your local env file from the template, then edit the values if you like:

    ```sh
    cp .env.example .env              # macOS / Linux / Git Bash
    Copy-Item .env.example .env       # PowerShell
    ```

2. Start PostgreSQL 17:

    ```sh
    docker compose up -d
    ```

    This creates two databases: the value of `POSTGRES_DB` (default `hotel`) for development, and `hotel_test` for the test suite.

3. Stop it with `docker compose down`. Your data stays in the `pgdata` volume. `docker compose down -v` also deletes the volume and all local data.

## Backend

Run these in `backend/`:

```sh
uv sync                                 # install dependencies into .venv
uv run alembic upgrade head            # apply database migrations
uv run uvicorn app.main:app --reload    # dev server: http://127.0.0.1:8000/api/health
```

The backend reads `DATABASE_URL` from the root `.env` (see `.env.example`).

Checks:

```sh
uv run pytest
uv run ruff check
uv run ruff format --check
uv run mypy app tests
```

## Frontend

Run these in `frontend/`, with the backend running:

```sh
npm install
npm run dev        # http://localhost:5173 (forwards /api to the backend)
```

Checks:

```sh
npm run build      # type check + production build
npm run lint
npm run format:check
```

## Known limitations

- **Two tabs refreshing at the same moment can log you out.** Refresh tokens rotate, and reusing an old one revokes every session (reuse detection). If two tabs refresh with the same cookie at once, the second looks like reuse. A shared refresh promise handles this within one tab, not across tabs.
- **A failed logout request leaves the refresh cookie valid.** If the logout call fails (for example, offline), the app still shows you as logged out, but the cookie stays valid until it expires (14 days) or is used again.
