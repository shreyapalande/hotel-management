// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Booking, Role } from "../../api/types";
import { callsTo, json, type Route } from "../../test/fakeBackend";
import {
  ANN_AT_CEDAR,
  apiError,
  bodyOf,
  BOOKINGS,
  quoteFor,
  renderAt,
  TODAY,
  todayFor,
} from "../../test/propertyBackend";

// Ann in Cedar, 5 to 8 January, 2 guests, without breakfast: 540.00.
// Adding it costs 15 x 3 nights x 2 guests = 90.00, so 630.00 in all.
const ANN: Booking = {
  ...ANN_AT_CEDAR,
  has_breakfast: false,
  extras_price: "0.00",
  total_price: "540.00",
};
const CHECK_IN = `/p/1/checkin/${ANN.id}`;

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => vi.unstubAllGlobals());

type Options = {
  bookings?: Booking[];
  today?: string;
  role?: Role;
  routes?: Record<string, Route>;
};

function openPage({ bookings = [ANN], today, role = "front_desk", routes }: Options = {}) {
  return renderAt(CHECK_IN, { role, routes, lodge: { bookings, today } });
}

const breakfast = () => screen.findByLabelText<HTMLInputElement>(/Add breakfast/);
const payment = (amount: string) =>
  screen.findByLabelText<HTMLInputElement>(`The guest has paid ${amount}`);
const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Check in" });

/** The body of every check-in sent. The preview has the same address, as a GET. */
function sent(fetchMock: ReturnType<typeof renderAt>["fetchMock"]) {
  return callsTo(fetchMock, `${BOOKINGS}/${ANN.id}/check-in`)
    .filter((init) => init.method === "POST")
    .map(bodyOf);
}

describe("Check-in page", () => {
  it("checks in with breakfast and lands on the booking", async () => {
    // Today answers slowly once Check in is clicked. If the page refetched its
    // data before leaving, it would wait for that with the booking already
    // loaded again, and answer its own success with "already checked in".
    let clicked = false;
    const { fetchMock } = openPage({
      routes: {
        [`GET ${TODAY}`]: async () => {
          if (clicked) await new Promise((resolve) => setTimeout(resolve, 100));
          return json(200, todayFor([ANN], ANN.check_in));
        },
      },
    });
    // Watched all the way: at the end, a message that flashed up is gone again.
    let flashed = false;
    const observer = new MutationObserver(() => {
      if (/already checked in/i.test(document.body.textContent)) flashed = true;
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    await user.click(await breakfast());
    await user.click(await payment("$630.00"));
    clicked = true;
    await user.click(button());

    // Only the booking page shows the status.
    await screen.findByText("Checked in", { selector: "span" });
    observer.disconnect();
    expect(sent(fetchMock)).toEqual([{ add_breakfast: true, amount_paid: "630.00" }]);
    expect(flashed).toBe(false);
  });

  it("needs the payment ticked, and changing breakfast unticks it", async () => {
    openPage();
    const paid = await payment("$540.00");
    expect(button().disabled).toBe(true);

    await user.click(paid);
    expect(button().disabled).toBe(false);

    await user.click(await breakfast());
    expect((await payment("$630.00")).checked).toBe(false);
    expect(button().disabled).toBe(true);

    // Back to the amount that was ticked before: still not paid.
    await user.click(await breakfast());
    expect((await payment("$540.00")).checked).toBe(false);
    expect(button().disabled).toBe(true);
  });

  it("doesn't offer breakfast that is already included", async () => {
    const { fetchMock } = openPage({ bookings: [ANN_AT_CEDAR] });

    await user.click(await payment("$630.00"));
    expect(screen.queryByLabelText(/Add breakfast/)).toBeNull();
    await user.click(button());

    await screen.findByText("Checked in", { selector: "span" });
    expect(sent(fetchMock)).toEqual([{ add_breakfast: false, amount_paid: "630.00" }]);
  });

  it("sends one request for two clicks", async () => {
    // Held back, so the second click comes while the first request still runs.
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const { fetchMock } = openPage({
      routes: {
        [`POST ${BOOKINGS}/:bid/check-in`]: async () => {
          await held;
          return json(200, { ...ANN, status: "checked_in" });
        },
      },
    });
    await user.click(await payment("$540.00"));
    await user.click(button());
    await user.click(screen.getByRole("button", { name: "Checking in…" }));

    expect(sent(fetchMock)).toHaveLength(1);
    answer();
    await screen.findByRole("link", { name: "Ann Archer" }); // the booking page
    expect(sent(fetchMock)).toHaveLength(1);
  });
});

describe("A check-in the server refuses", () => {
  it("CABIN_OCCUPIED: says who must leave first, and keeps what was ticked", async () => {
    const bob: Booking = {
      ...ANN,
      id: 9,
      check_in: "2027-01-02",
      check_out: "2027-01-05",
      status: "checked_in",
    };
    openPage({ bookings: [ANN, bob] });
    await user.click(await breakfast());
    await user.click(await payment("$630.00"));
    await user.click(button());

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Cedar still has a guest. Check them out first.",
    );
    expect(screen.getByRole("link", { name: "Go to Today" }).getAttribute("href")).toBe("/p/1");
    expect((await breakfast()).checked).toBe(true);
    expect((await payment("$630.00")).checked).toBe(true);
    expect(button().disabled).toBe(false);
  });

  it("TOTAL_CHANGED: shows the new total, unticks the payment and keeps breakfast", async () => {
    let price = "15.00";
    const { fetchMock } = openPage({
      routes: {
        [`GET ${BOOKINGS}/:bid/check-in`]: () => json(200, quoteFor(ANN, price)),
        [`POST ${BOOKINGS}/:bid/check-in`]: () =>
          apiError(409, "TOTAL_CHANGED", "The amount paid doesn't match the total"),
      },
    });
    await user.click(await breakfast());
    await user.click(await payment("$630.00"));
    price = "20.00"; // a Manager: 540 + 20 x 3 nights x 2 guests = 660
    await user.click(button());

    expect((await screen.findByRole("alert")).textContent).toBe(
      "The total has changed to $660.00. Check the payment again.",
    );
    expect((await payment("$660.00")).checked).toBe(false);
    expect((await breakfast()).checked).toBe(true);
    expect(button().disabled).toBe(true);
    expect(sent(fetchMock)).toHaveLength(1);
  });

  it("INVALID_STATUS: loads the booking again and says what it is now", async () => {
    let current = ANN;
    openPage({
      routes: {
        [`GET ${BOOKINGS}/:bid`]: () => json(200, current),
        [`POST ${BOOKINGS}/:bid/check-in`]: () => {
          current = { ...ANN, status: "cancelled" }; // a Manager was first
          return apiError(409, "INVALID_STATUS", "This one is cancelled");
        },
      },
    });
    await user.click(await payment("$540.00"));
    await user.click(button());

    await screen.findByText("This booking was cancelled");
    expect(screen.queryByRole("button", { name: "Check in" })).toBeNull();
  });
});

describe("Nothing to check in", () => {
  it.each<[string, Options, string]>([
    ["too early", { today: "2027-01-04" }, "This stay begins on Jan 5, 2027"],
    ["the check-out day", { today: "2027-01-08" }, "This stay ended on Jan 8, 2027"],
    [
      "checked in",
      { bookings: [{ ...ANN, status: "checked_in" }] },
      "This booking is already checked in",
    ],
    [
      "checked out",
      { bookings: [{ ...ANN, status: "checked_out" }] },
      "This booking is already checked out",
    ],
    ["cancelled", { bookings: [{ ...ANN, status: "cancelled" }] }, "This booking was cancelled"],
  ])("%s: says why, with a link and no form", async (_name, options, reason) => {
    openPage(options);

    await screen.findByRole("heading", { name: reason });
    expect(screen.getByRole("link", { name: "See the booking" }).getAttribute("href")).toBe(
      `/p/1/bookings/${ANN.id}`,
    );
    expect(screen.queryByRole("button", { name: "Check in" })).toBeNull();
  });

  it("shows Forbidden to a viewer, and asks for no price", async () => {
    const { fetchMock } = openPage({ role: "viewer" });

    await screen.findByRole("heading", { name: "Forbidden" });
    expect(callsTo(fetchMock, `${BOOKINGS}/${ANN.id}/check-in`)).toEqual([]);
  });

  it("says Booking not found for an unknown booking", async () => {
    openPage({ bookings: [] });

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Booking not found" })).toBeTruthy(),
    );
  });
});
