# Hotel management system

Multi-property cabin rental staff dashboard. Staff roles per property: owner, manager, front_desk, viewer.

## Stack

- Backend: Python 3.14 (pinned in backend/.python-version; requires-python >=3.12), FastAPI, SQLAlchemy 2.1 (async, 2.0-style select() only), asyncpg, Alembic, Pydantic v2, pydantic-settings, uv
- Frontend: React + TypeScript (strict), Vite, React Router, TanStack Query, React Hook Form + Zod, Tailwind
- DB: PostgreSQL 17 (Neon in prod, Docker locally)

## Structure

- backend/app/api/ routers: HTTP only, no business rules
- backend/app/services/ business rules, transactions
- backend/app/models/ SQLAlchemy tables
- backend/app/schemas/ Pydantic request/response models
- backend/alembic/ migrations
- frontend/src/api/ fetch client + TanStack Query hooks
- frontend/src/features/ one folder per feature (auth, cabins, bookings...)

## Commands

(fill in as each one starts working)

- `docker compose up -d`: start local Postgres 17 (needs `.env`, copied from `.env.example`)

Backend (run in backend/):

- `uv sync`: install dependencies
- `uv run uvicorn app.main:app --reload`: dev server on http://127.0.0.1:8000
- `uv run pytest`: tests
- `uv run ruff check` and `uv run ruff format --check`: lint and formatting
- `uv run mypy app tests`: type check

## Conventions

- Python: snake_case, type hints everywhere, ruff + mypy clean
- TS: no `any`; components PascalCase, hooks useX
- Errors: {"error": {"code": "UPPER_SNAKE", "message": "..."}}
- Money: NUMERIC(10,2) / Decimal, never float
- Every query inside a property filters by property_id
- Permissions are checked by permission name, never by role name
- Transactions: sessions autobegin; never call session.begin() (dependencies such as the permission check read on the same session first, so begin() would raise "A transaction is already begun"). Services end their work with `await session.commit()`; get_session's context manager rolls back anything uncommitted on errors
- Never log or print settings (DATABASE_URL contains the password)

## Patterns we use

- Layered: router -> service -> model
- FastAPI Depends() for db session, current user, require_permission
- Database constraints as the final guard (exclusion constraint, CHECKs, composite FKs)

## Patterns we DON'T use

- No repository layer over SQLAlchemy, no CQRS/mediator
- No session.query() (1.x API), no lazy loading in async code: use selectinload
- No fetching in useEffect; no Redux; no tokens in localStorage
- No SQLite, not even in tests
- No new libraries without asking me

## Domain terms

- Property: one hotel/site. Cabin: a rentable unit in a property.
- Membership: a user's role at one property.
- Booking.stay: daterange [check_in, check_out); check-out day is free for the next guest.
- "Check in" (action) moves status unconfirmed -> checked_in; check_in (column) is the arrival date.
- "Today" is computed in the property's timezone.

## Testing

- pytest against real Postgres; each test runs in a rolled-back transaction
- Permission matrix test must cover every new protected endpoint
- Frontend: Vitest + React Testing Library

## Workflow

- Single branch (master), no feature branches; commit messages: "feat: ...", "fix: ...", "chore: ..."
- Run tests + lint before every commit

## How I want to work

- I'm learning. Explain your approach first and wait for my OK.
- Small changes, one step at a time.
- Core logic (permissions, bookings, pricing, their tests): review my code, don't write it.
- When you choose between options, name the alternative and why not.
- Say when you're unsure about a library API, and check the docs.
