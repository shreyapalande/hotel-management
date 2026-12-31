// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Booking, Role } from "../../api/types";
import { callsTo, json, type Route } from "../../test/fakeBackend";
import {
  ANN_AT_CEDAR,
  apiError,
  BOOKINGS,
  LODGE_PATH,
  renderAt,
  TODAY,
  todayFor,
} from "../../test/propertyBackend";

// The hotel's date in these tests: 5 January 2027.
const DATE = "2027-01-05";

function stay(id: number, cabin: string, dates: [string, string], more: Partial<Booking> = {}) {
  const [check_in, check_out] = dates;
  return { ...ANN_AT_CEDAR, id, cabin: { id, name: cabin }, check_in, check_out, ...more };
}

const checkedIn = { status: "checked_in" } as const;
const ARRIVES = stay(1, "Arrives", ["2027-01-05", "2027-01-08"]);
const LATE = stay(2, "Came late", ["2027-01-04", "2027-01-07"]);
const TOMORROW = stay(3, "Tomorrow", ["2027-01-06", "2027-01-08"]);
const LEAVES = stay(4, "Leaves", ["2027-01-02", "2027-01-05"], checkedIn);
const OVERDUE = stay(5, "Overstayed", ["2027-01-01", "2027-01-04"], checkedIn);
const STAYS = stay(6, "Stays", ["2027-01-03", "2027-01-12"], { ...checkedIn, num_guests: 1 });
const ALL = [ARRIVES, LATE, TOMORROW, LEAVES, OVERDUE, STAYS];

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openToday(
  bookings: Booking[] = ALL,
  { role = "front_desk", routes = {} }: { role?: Role; routes?: Record<string, Route> } = {},
) {
  const result = renderAt("/p/1", { role, routes, lodge: { bookings, today: DATE } });
  await screen.findByRole("heading", { name: "Today, Jan 5, 2027" });
  return result;
}

/** The text of each row in a list, e.g. rows("Arrivals (2)"). */
function rows(title: string) {
  const list = within(screen.getByRole("region", { name: title }));
  return list.queryAllByRole("listitem").map((li) => li.textContent);
}

/** The row of one cabin. */
function row(cabin: string) {
  return within(screen.getByText(cabin).closest("li")!);
}

function checkOuts(fetchMock: ReturnType<typeof renderAt>["fetchMock"], id: number) {
  return callsTo(fetchMock, `${BOOKINGS}/${id}/check-out`);
}

describe("Today", () => {
  it("puts each booking in its list, with labels and counts", async () => {
    await openToday();

    const [arrives, late] = rows("Arrivals (2)");
    expect(arrives).toContain("Arrives");
    expect(arrives).toContain("Ann Archer");
    expect(arrives).toContain("Jan 5, 2027 – Jan 8, 2027");
    expect(arrives).toContain("2 guests");
    expect(row("Arrives").queryByText("Late")).toBeNull();
    expect(late).toContain("Came late");
    expect(row("Came late").getByText("Late")).toBeTruthy();

    expect(rows("Departures (2)")).toHaveLength(2);
    expect(row("Leaves").queryByText("Overdue")).toBeNull();
    expect(row("Overstayed").getByText("Overdue")).toBeTruthy();

    expect(rows("Staying (1)")[0]).toContain("1 guest");
    expect(screen.queryByText("Tomorrow")).toBeNull();
  });

  it("says so when a list is empty", async () => {
    await openToday([]);

    expect(screen.getByText("No arrivals today.")).toBeTruthy();
    expect(screen.getByText("No departures today.")).toBeTruthy();
    expect(screen.getByText("Nobody is staying on after today.")).toBeTruthy();
  });

  it("uses the server's date, not the computer's", async () => {
    // The computer is five days ahead: by its date everyone would be late.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-10T12:00:00Z") });
    await openToday([ARRIVES, LEAVES]);

    expect(screen.queryByText("Late")).toBeNull();
    expect(screen.queryByText("Overdue")).toBeNull();
  });

  it("links each row to its guest and its booking", async () => {
    await openToday();

    const guest = row("Came late").getByRole("link", { name: "Ann Archer" });
    expect(guest.getAttribute("href")).toBe(`/p/1/guests/${LATE.guest.id}`);
    const booking = row("Came late").getByRole("link", { name: "Jan 4, 2027 – Jan 7, 2027" });
    expect(booking.getAttribute("href")).toBe(`/p/1/bookings/${LATE.id}`);
  });

  it("offers New booking to the front desk", async () => {
    await openToday();

    const link = screen.getByRole("link", { name: "New booking" });
    expect(link.getAttribute("href")).toBe("/p/1/bookings/new");
  });

  it("hides New booking from a viewer", async () => {
    await openToday(ALL, { role: "viewer" });

    expect(screen.queryByRole("link", { name: "New booking" })).toBeNull();
  });

  it("shows a viewer the lists without buttons", async () => {
    await openToday(ALL, { role: "viewer" });

    expect(rows("Staying (1)")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Check out" })).toBeNull();
  });
});

describe("Check in", () => {
  it("links each arrival to its Check-in page", async () => {
    await openToday();

    const link = row("Came late").getByRole("link", { name: "Check in" });
    expect(link.getAttribute("href")).toBe(`/p/1/checkin/${LATE.id}`);
    expect(screen.getAllByRole("link", { name: "Check in" })).toHaveLength(2);
  });

  it("isn't offered to a viewer", async () => {
    await openToday(ALL, { role: "viewer" });

    expect(rows("Arrivals (2)")).toHaveLength(2);
    expect(screen.queryByRole("link", { name: "Check in" })).toBeNull();
  });
});

describe("Check out", () => {
  it("asks first, and backing out sends nothing", async () => {
    const { fetchMock } = await openToday();

    await user.click(row("Leaves").getByRole("button", { name: "Check out" }));
    expect(checkOuts(fetchMock, LEAVES.id)).toHaveLength(0);
    await user.click(row("Leaves").getByRole("button", { name: "Keep checked in" }));

    expect(row("Leaves").getByRole("button", { name: "Check out" })).toBeTruthy();
    expect(checkOuts(fetchMock, LEAVES.id)).toHaveLength(0);
  });

  it("sends one request for two clicks, and the guest leaves the list", async () => {
    let bookings = [LEAVES, OVERDUE];
    // Held back, so the second click comes while the first request still runs.
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const { fetchMock } = await openToday([], {
      routes: {
        [`GET ${TODAY}`]: () => json(200, todayFor(bookings, DATE)),
        [`POST ${BOOKINGS}/:bid/check-out`]: async () => {
          await held;
          bookings = [OVERDUE];
          return json(200, { ...LEAVES, status: "checked_out" });
        },
      },
    });

    await user.click(row("Leaves").getByRole("button", { name: "Check out" }));
    await user.click(row("Leaves").getByRole("button", { name: "Confirm check-out" }));
    await user.click(row("Leaves").getByRole("button", { name: "Checking out…" }));
    expect(checkOuts(fetchMock, LEAVES.id)).toHaveLength(1);
    answer();

    await screen.findByRole("region", { name: "Departures (1)" });
    expect(screen.queryByText("Leaves")).toBeNull();
    expect(checkOuts(fetchMock, LEAVES.id)).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns about the remaining nights only before the last day", async () => {
    await openToday();
    const warning = /booked until Jan 12, 2027\. The remaining nights will be free to book/;

    await user.click(row("Stays").getByRole("button", { name: "Check out" }));
    expect(row("Stays").getByText(warning)).toBeTruthy();

    await user.click(row("Leaves").getByRole("button", { name: "Check out" }));
    await user.click(row("Overstayed").getByRole("button", { name: "Check out" }));
    expect(screen.getAllByText(/booked until/)).toHaveLength(1);
  });

  it("keeps the message when a colleague was first and the row is gone", async () => {
    let bookings = [LEAVES, STAYS];
    await openToday([], {
      routes: {
        [`GET ${TODAY}`]: () => json(200, todayFor(bookings, DATE)),
        [`POST ${BOOKINGS}/:bid/check-out`]: () => {
          bookings = [STAYS];
          return apiError(409, "INVALID_STATUS", "Only checked-in bookings can be checked out");
        },
      },
    });

    await user.click(row("Leaves").getByRole("button", { name: "Check out" }));
    await user.click(row("Leaves").getByRole("button", { name: "Confirm check-out" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Ann Archer was already checked out of Leaves.",
    );
    expect(rows("Departures (0)")).toEqual([]);
  });
});

describe("An open Check out question", () => {
  it("says so when the minute refresh removes its booking", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let bookings = [LEAVES, STAYS];
    const { fetchMock } = await openToday([], {
      routes: { [`GET ${TODAY}`]: () => json(200, todayFor(bookings, DATE)) },
    });
    await user.click(row("Leaves").getByRole("button", { name: "Check out" }));
    expect(screen.queryByRole("alert")).toBeNull();

    bookings = [STAYS]; // a colleague checks them out
    await vi.advanceTimersByTimeAsync(60_000);

    await screen.findByRole("region", { name: "Departures (0)" });
    expect(screen.getByRole("alert").textContent).toBe(
      "Ann Archer was already checked out of Leaves.",
    );
    expect(checkOuts(fetchMock, LEAVES.id)).toHaveLength(0);

    // Asking about another guest clears it.
    await user.click(row("Stays").getByRole("button", { name: "Check out" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("never says so about my own check-out, even if a refresh beats its answer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let bookings = [LEAVES, STAYS];
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await openToday([], {
      routes: {
        [`GET ${TODAY}`]: () => json(200, todayFor(bookings, DATE)),
        [`POST ${BOOKINGS}/:bid/check-out`]: async () => {
          bookings = [STAYS]; // saved, but the answer is slow
          await held;
          return json(200, { ...LEAVES, status: "checked_out" });
        },
      },
    });
    await user.click(row("Leaves").getByRole("button", { name: "Check out" }));
    await user.click(row("Leaves").getByRole("button", { name: "Confirm check-out" }));

    await vi.advanceTimersByTimeAsync(60_000);
    await screen.findByRole("region", { name: "Departures (0)" });
    expect(screen.queryByRole("alert")).toBeNull();

    answer();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Refreshing", () => {
  it("asks again after a minute, and keeps the lists when that fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let bookings = [ARRIVES];
    let broken = false;
    await openToday([], {
      routes: {
        [`GET ${TODAY}`]: () =>
          broken
            ? apiError(500, "INTERNAL_ERROR", "Something went wrong")
            : json(200, todayFor(bookings, DATE)),
      },
    });
    expect(rows("Arrivals (1)")).toHaveLength(1);

    bookings = [ARRIVES, LATE]; // a colleague's work
    await vi.advanceTimersByTimeAsync(60_000);
    await screen.findByRole("region", { name: "Arrivals (2)" });

    broken = true;
    await vi.advanceTimersByTimeAsync(60_000);
    await screen.findByText(/Couldn't refresh/);
    expect(rows("Arrivals (2)")).toHaveLength(2);
  });

  it("refreshes after a new timezone is saved", async () => {
    // Today opens first, so its answer is in the cache when Settings saves.
    const { fetchMock, queryClient } = await openToday(ALL, { role: "manager" });
    await user.click(screen.getByRole("link", { name: "Settings" }));
    const timezone = await screen.findByLabelText("Timezone");
    await user.clear(timezone);
    await user.type(timezone, "Pacific/Auckland");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await screen.findByText("Saved");
    expect(callsTo(fetchMock, LODGE_PATH).some((init) => init.method === "PATCH")).toBe(true);
    await waitFor(() =>
      expect(
        queryClient.getQueryCache().find({ queryKey: ["properties", 1, "today"] })?.state
          .isInvalidated,
      ).toBe(true),
    );
  });
});
