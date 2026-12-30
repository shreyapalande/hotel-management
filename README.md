# Hotel management system

[![CI](https://github.com/shreyapalande/hotel-management/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/shreyapalande/hotel-management/actions/workflows/ci.yml)

A staff dashboard for cabin hotels: take bookings, check guests in and out, and give each colleague a role at each hotel.

**[Open the live demo](https://hotel-management-jet-three.vercel.app/login)** and click **Try as Front desk**. No account needed. The first visit can take up to a minute, because the free server has to wake up. Then check in one of today's arrivals.

The demo hotel is shared and resets often, so please don't enter real personal details.

![Today: who arrives, leaves and stays](docs/images/today.png)

A new booking shows the free cabins with their final price:

![Choosing a cabin](docs/images/new-booking.png)

Two people confirm the same cabin at the same time, for dates that overlap. The right one gets it, the left one is told and picks another:

!["Cedar was just booked for these dates" on the left, the booking on the right](docs/images/just-booked.png)

**Built with** FastAPI, SQLAlchemy (async) and PostgreSQL 17; React, TypeScript, TanStack Query and Tailwind. Hosted on Render, Neon and Vercel.

## Design decisions

### No double bookings

Checking "is the cabin free?" and then saving isn't safe, because two people can both get a yes. So the database itself refuses two active bookings of one cabin that share a night, using a Postgres exclusion constraint. The server also locks the cabin row for a moment while saving, so requests wait their turn instead of deadlocking, and the second person gets a clear "just booked" message. A test sends five bookings for the same cabin at once, and exactly one wins.

### Permissions

Each person has a role per hotel, so someone can be Owner of one and Viewer of another. Routes check permissions such as `booking.cancel`, not role names. The server checks every request; hiding a button is only for convenience. One test tries the protected routes as every role and as a stranger, who gets a 404, so they can't even tell that the hotel exists.

### What day is it at the hotel?

At 9 PM in New York it's already tomorrow on a server that runs in UTC. With the server's date, staff would see the wrong arrivals, and a one-night guest who arrives late would be refused. So each hotel stores its timezone, and "today" is always worked out from it. Tests use a fixed time when the two dates differ.

## Roles and permissions

| | Viewer | Front desk | Manager | Owner |
| --- | :-: | :-: | :-: | :-: |
| See Today, bookings, cabins, guests and the team | ✓ | ✓ | ✓ | ✓ |
| Make bookings, check guests in and out | | ✓ | ✓ | ✓ |
| Add and edit guests | | ✓ | ✓ | ✓ |
| Cancel bookings | | | ✓ | ✓ |
| Add, edit and archive cabins | | | ✓ | ✓ |
| Change the hotel's settings | | | ✓ | ✓ |
| Invite, change and remove Viewers and Front desk | | | ✓ | ✓ |
| Invite, change and remove Managers | | | | ✓ |

## Run it locally

You need [uv](https://docs.astral.sh/uv/), Node.js 26 and Docker.

1. Copy `.env.example` to `.env`. Fill in `JWT_SECRET`; the file shows the command that makes one. For the one-click demo buttons, also set `DEMO_ENABLED=true`.
2. Start PostgreSQL from the main folder: `docker compose up -d`
3. In `backend/`:

    ```sh
    uv sync
    uv run alembic upgrade head
    uv run python -m scripts.seed           # demo data; only runs on a local database
    uv run uvicorn app.main:app --reload
    ```

4. In `frontend/`, in a second terminal:

    ```sh
    npm install
    npm run dev
    ```

5. Open http://localhost:5173 and log in as `seed-frontdesk@example.com` with the password `seed-password-1`. `seed-owner`, `seed-manager` and `seed-viewer` work too.

The seed is built around today's date. On a later day, run it again with `--reset`, which deletes every booking at the two seeded hotels and builds new ones.

## Tests

```sh
# in backend/, with the database running
uv run pytest
uv run ruff check
uv run ruff format --check
uv run mypy app tests scripts

# in frontend/ (on Windows, use PowerShell instead of Git Bash)
npm test
npm run lint
npm run format:check
npm run build
```

The backend tests use a real PostgreSQL database, `hotel_test`, including the tests where two people act at the same moment. GitHub Actions runs all of these checks on every pull request.

## What I left out

- **Editing a booking:** you cancel it and book again, so there is only one set of rules for dates and prices.
- **Online payment and refunds:** staff take the money at the desk and confirm the amount at check-in.
- **Emails:** an invitation is a link that you copy and send yourself.
- **A no-show status:** a guest who never came stays unconfirmed until a Manager cancels the booking.
- **Deleting a hotel, handing it to a new owner, and deleting guests:** planned for later.

Known limitations:

- **Two tabs that refresh at the same moment can log you out.** A refresh token works once, and using it again ends all your sessions, in case it was stolen.
- **If the logout request fails,** for example offline, the page logs you out, but the cookie stays valid until it expires (14 days) or is used again.
- **There is no rate limiting,** neither on login nor on the demo.

If a release goes wrong: [how to roll back](docs/rollback.md).
