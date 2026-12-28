// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Booking } from "../../api/types";
import { callsTo, json, type Route } from "../../test/fakeBackend";
import { ANN_AT_CEDAR, BOOKINGS, renderAt } from "../../test/propertyBackend";

// What must never go wrong around a check-in: the moment of leaving the page,
// and a connection that drops. The page's own behaviour has its own tests.

const CHECK_IN = `/p/1/checkin/${ANN_AT_CEDAR.id}`;
const BOOKING = `${BOOKINGS}/${ANN_AT_CEDAR.id}`;
const CHECKED_IN: Booking = { ...ANN_AT_CEDAR, status: "checked_in", is_paid: true };

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => vi.unstubAllGlobals());

const checkInButton = () => screen.findByRole("button", { name: "Check in" });

async function payAndCheckIn() {
  await user.click(await screen.findByLabelText(/The guest has paid/));
  await user.click(await checkInButton());
}

function posts(fetchMock: ReturnType<typeof renderAt>["fetchMock"]) {
  return callsTo(fetchMock, `${BOOKING}/check-in`).filter((init) => init.method === "POST");
}

describe("Leaving after a check-in", () => {
  it("never says already checked in, or offers Check in again, while the booking loads", async () => {
    let saved = false;
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    // The real router. Starting on the booking page puts "unconfirmed" in the
    // cache, which is what the page after the check-in must not trust.
    const { fetchMock } = renderAt(`/p/1/bookings/${ANN_AT_CEDAR.id}`, {
      role: "front_desk",
      browserRouter: true,
      routes: {
        [`GET ${BOOKINGS}/:bid`]: async () => {
          if (!saved) return json(200, ANN_AT_CEDAR);
          await held; // slow, once the check-in is saved
          return json(200, CHECKED_IN);
        },
        [`POST ${BOOKINGS}/:bid/check-in`]: () => {
          saved = true;
          return json(200, CHECKED_IN);
        },
      },
    });
    await user.click(await screen.findByRole("link", { name: "Check in" }));
    await user.click(await screen.findByLabelText(/The guest has paid/));
    const button = await checkInButton();

    // Every change to the page from the click on, not only how it ends.
    const wrong: string[] = [];
    let clicked = false;
    const observer = new MutationObserver(() => {
      if (!clicked) return;
      if (/already checked in/i.test(document.body.textContent)) wrong.push("already checked in");
      const again = [...document.querySelectorAll("a, button")].some(
        (e) => e.textContent.trim() === "Check in",
      );
      if (again) wrong.push("Check in offered again");
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
    button.addEventListener("click", () => (clicked = true));
    await user.click(button);

    await waitFor(() => expect(window.location.pathname).toBe(`/p/1/bookings/${ANN_AT_CEDAR.id}`));
    await screen.findByText("Loading booking…");
    // Long enough for anything late, such as a cached answer, to show up.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(wrong).toEqual([]);

    answer();
    await screen.findByText("Checked in", { selector: "span" });
    observer.disconnect();
    expect(wrong).toEqual([]);
    expect(posts(fetchMock)).toHaveLength(1);
  });
});

describe("A connection that fails during check-in", () => {
  /** The POST gets no answer; `then` is what the booking is afterwards. */
  function lostAnswer(then: () => Response | Promise<Response>): Record<string, Route> {
    let sent = false;
    return {
      [`GET ${BOOKINGS}/:bid`]: () => (sent ? then() : json(200, ANN_AT_CEDAR)),
      [`POST ${BOOKINGS}/:bid/check-in`]: () => {
        sent = true;
        return Promise.reject(new TypeError("Failed to fetch"));
      },
    };
  }

  it("blocks another try until the booking is reloaded, then allows it", async () => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const { fetchMock } = renderAt(CHECK_IN, {
      routes: lostAnswer(async () => {
        await held;
        return json(200, ANN_AT_CEDAR);
      }),
    });
    await payAndCheckIn();

    await screen.findByText(/we don't know whether the check-in was saved\. Reloading/);
    const payment = screen.getByLabelText<HTMLInputElement>(/The guest has paid/);
    expect(payment.checked).toBe(false);
    expect(payment.disabled).toBe(true);

    answer();
    await screen.findByText(/It isn't checked in: you can try again/);
    expect(payment.disabled).toBe(false);
    await payAndCheckIn();
    await waitFor(() => expect(posts(fetchMock)).toHaveLength(2));
  });

  it("shows that it was saved after all", async () => {
    const { fetchMock } = renderAt(CHECK_IN, { routes: lostAnswer(() => json(200, CHECKED_IN)) });
    await payAndCheckIn();

    await screen.findByText("This booking is already checked in");
    expect(screen.getByText(/we reloaded the booking/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check in" })).toBeNull();
    expect(posts(fetchMock)).toHaveLength(1);
  });

  it("allows no try while the booking can't be reloaded", async () => {
    let online = false;
    const { fetchMock } = renderAt(CHECK_IN, {
      routes: lostAnswer(() =>
        online ? json(200, ANN_AT_CEDAR) : Promise.reject(new TypeError("Failed to fetch")),
      ),
    });
    await payAndCheckIn();

    await screen.findByText(/Reload the booking before you try again/);
    expect(screen.queryByRole("button", { name: "Check in" })).toBeNull();

    online = true;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText(/It isn't checked in: you can try again/);
    expect(await checkInButton()).toBeTruthy();
    expect(posts(fetchMock)).toHaveLength(1);
  });
});
