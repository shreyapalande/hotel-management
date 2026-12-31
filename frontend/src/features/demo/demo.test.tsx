// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Booking, User } from "../../api/types";
import { SLOW_AFTER_MS } from "../../components/Loading";
import { ADA, ADA_PASSWORD, DEMO, gate, ME } from "../../test/authBackend";
import {
  afterPendingCallbacks,
  authorization,
  callsTo,
  invalidToken,
  json,
} from "../../test/fakeBackend";
import {
  accessFor,
  ACCESS,
  ANN_AT_CEDAR,
  apiError,
  AVAILABILITY,
  BIRCH,
  BOOKINGS,
  bodyOf,
  CABINS,
  CEDAR,
  GUESTS,
  renderAt,
  TODAY,
  todayFor,
} from "../../test/propertyBackend";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => vi.unstubAllGlobals());

const BANNER =
  "Shared demo. Anyone can see what you type, and it resets often. Don't enter real personal details.";
const RESET = /The demo was probably reset while you were here/;

function demoButtons(): HTMLButtonElement[] {
  return screen.queryAllByRole<HTMLButtonElement>("button", { name: /^(Try as|Opening the demo)/ });
}
function tryAs(role: string): Promise<HTMLButtonElement> {
  return screen.findByRole<HTMLButtonElement>("button", { name: new RegExp(`^Try as ${role}`) });
}
function enabled(button: HTMLButtonElement): Promise<void> {
  return waitFor(() => expect(button.disabled).toBe(false));
}
function posts(fetchMock: ReturnType<typeof renderAt>["fetchMock"]): RequestInit[] {
  return callsTo(fetchMock, DEMO).filter((init) => init.method === "POST");
}
async function logInAsAda() {
  await user.type(screen.getByLabelText("Email"), ADA.email);
  await user.type(screen.getByLabelText("Password"), ADA_PASSWORD);
  await user.click(screen.getByRole("button", { name: "Log in" }));
}
/** GET /users/me that fails for logged-in users until `broken` is false. */
function flakyMe() {
  const me = {
    broken: true,
    route: (init: RequestInit, current: User): Response => {
      if (authorization(init) === null) return invalidToken();
      return me.broken ? new Response("Bad gateway", { status: 502 }) : json(200, current);
    },
  };
  return me;
}
/** "Go to Today" next to the explanation leads to the Today page. */
async function followsLinkToToday() {
  await user.click(screen.getByRole("link", { name: "Go to Today" }));
  await screen.findByRole("heading", { name: /^Today,/ });
}

describe("demo buttons on the login page", () => {
  it("wait, disabled, until the server answers", async () => {
    const status = gate();
    const { session } = renderAt("/login", { demo: "logged out" });
    session.demoStatusDone = status.done;
    await screen.findByText("Waking up the server…");

    const buttons = demoButtons();
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Try as Front desk Check guests in and out, and make bookings",
      "Try as Manager Also cancel bookings, and change cabins, settings and the team",
      "Try as Owner Everything a Manager does, and manage the Managers",
      "Try as Viewer Look at everything, change nothing",
    ]);
    expect(buttons.every((b) => b.disabled)).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Log in" }).disabled).toBe(false);

    status.open();

    await enabled(buttons[0]);
    expect(demoButtons().every((b) => !b.disabled)).toBe(true);
    expect(screen.queryByText("Waking up the server…")).toBeNull();
  });

  it("are not there when the demo is off", async () => {
    const { fetchMock } = renderAt("/login", { loggedIn: false });

    await screen.findByRole("heading", { name: "Log in" });
    await waitFor(() => expect(demoButtons()).toEqual([]));
    expect(callsTo(fetchMock, DEMO)).toHaveLength(1);
    expect(screen.queryByText(/demo/i)).toBeNull();
  });

  it("don't stand in the way of the normal login when the check fails", async () => {
    renderAt("/login", {
      loggedIn: false,
      routes: { [`GET ${DEMO}`]: () => new Response("Bad gateway", { status: 502 }) },
    });
    await screen.findByText(/Couldn't check whether the demo is available/);
    expect(demoButtons()).toEqual([]);

    await logInAsAda();

    await screen.findByRole("heading", { name: "Your properties" });
  });

  it("come back when the check is tried again", async () => {
    let broken = true;
    renderAt("/login", {
      demo: "logged out",
      routes: {
        [`GET ${DEMO}`]: () =>
          broken ? new Response("Bad gateway", { status: 502 }) : json(200, { enabled: true }),
      },
    });
    const again = await screen.findByRole("button", { name: "Try again" });

    broken = false;
    await user.click(again);

    await enabled(await tryAs("Front desk"));
  });
});

describe("Waking up the server…", () => {
  afterEach(() => vi.useRealTimers());

  it("gets a second line after 3 seconds, until the server answers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const SLOW = "This can take up to a minute the first time.";
    const status = gate();
    const { session } = renderAt("/login", { demo: "logged out" });
    session.demoStatusDone = status.done;

    await screen.findByText("Waking up the server…");
    // Not SLOW_AFTER_MS - 1: the clock also runs by itself here.
    await act(() => vi.advanceTimersByTimeAsync(SLOW_AFTER_MS - 1000));
    expect(screen.queryByText(SLOW)).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(1000));
    // Both lines, in the part screen readers announce
    const announced = screen.getByText(SLOW).closest('[role="status"]');
    expect(announced?.textContent).toContain("Waking up the server…");

    status.open();
    await enabled(await tryAs("Front desk"));
    expect(screen.queryByText(SLOW)).toBeNull();
    expect(screen.queryByText("Waking up the server…")).toBeNull();
  });
});

describe("opening the demo", () => {
  it("goes straight to the hotel's Today, whatever page the visitor came from", async () => {
    // Sent to /login by RequireAuth, with "from" set to the bookings page.
    const { fetchMock } = renderAt("/p/1/bookings", { demo: "logged out" });
    const button = await tryAs("Front desk");
    await enabled(button);

    await user.click(button);

    await screen.findByRole("heading", { name: /^Today,/ });
    expect(posts(fetchMock).map(bodyOf)).toEqual([{ role: "front_desk" }]);
    expect(callsTo(fetchMock, BOOKINGS)).toEqual([]);
  });

  it("shows that it is working and ignores more clicks", async () => {
    const login = gate();
    const { fetchMock, session } = renderAt("/login", { demo: "logged out" });
    session.submitDone = login.done;
    const button = await tryAs("Front desk");
    const other = await tryAs("Owner");
    await enabled(button);

    // One after the other, with nothing in between: faster than any person.
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(other);

    await screen.findByText("Preparing the demo hotel. This can take a few seconds…");
    expect(button.textContent).toContain("Opening the demo…");
    expect(demoButtons().every((b) => b.disabled)).toBe(true);
    // Only the chosen row stands out: a spinner instead of its arrow
    const spinning = demoButtons().filter((b) => b.querySelector(".animate-spin") !== null);
    expect(spinning).toEqual([button]);
    // Nor a normal login next to it.
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Log in" }).disabled).toBe(true);
    await act(afterPendingCallbacks);
    expect(posts(fetchMock)).toHaveLength(1);

    login.open();
    await screen.findByRole("heading", { name: /^Today,/ });
    expect(posts(fetchMock)).toHaveLength(1);
  });

  it("says what went wrong, and can be tried again", async () => {
    const me = flakyMe();
    const { fetchMock, session } = renderAt("/login", {
      demo: "logged out",
      // Fails after the login itself worked.
      routes: { [ME]: (init) => me.route(init, session.user) },
    });
    const button = await tryAs("Viewer");
    await enabled(button);

    await user.click(button);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("The server had a problem. Please try again.");
    await enabled(button);

    me.broken = false;
    await user.click(button);
    await screen.findByRole("heading", { name: /^Today,/ });
    expect(posts(fetchMock)).toHaveLength(2);
  });
});

describe("banner", () => {
  it.each([
    ["/properties", "Your properties"],
    ["/p/1", /^Today,/],
    ["/p/1/bookings", "Bookings"],
    ["/p/1/bookings/new", "New booking"],
    ["/p/1/bookings/1", /^Cedar/],
    ["/p/1/checkin/1", "Check in"],
    ["/p/1/cabins", "Cabins"],
    ["/p/1/guests", "Guests"],
    ["/p/1/guests/1", "Ann Archer"],
    ["/p/1/members", "Team"],
    ["/p/1/settings", "Settings"],
    ["/no-such-page", "Page not found"],
  ])("is on %s for a demo user", async (path, heading) => {
    renderAt(path, { demo: "owner" });

    await screen.findByRole("heading", { name: heading });
    expect((await screen.findByRole("note")).textContent).toBe(BANNER);
  });

  it("is not shown to real users or before logging in", async () => {
    renderAt("/p/1", { role: "owner" });
    await screen.findByRole("heading", { name: /^Today,/ });
    expect(screen.queryByRole("note")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Log out" }));
    await screen.findByRole("heading", { name: "Log in" });
    expect(screen.queryByRole("note")).toBeNull();
  });
});

describe("creating a property", () => {
  it("is not offered to demo users", async () => {
    renderAt("/properties", { demo: "owner" });

    await screen.findByRole("link", { name: /Lakeside Lodge/ });
    expect(screen.queryByRole("heading", { name: "Create a property" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Create property" })).toBeNull();
  });

  it("is offered to everyone else", async () => {
    renderAt("/properties");

    await screen.findByRole("button", { name: "Create property" });
  });
});

describe("when the demo was reset while a page was open", () => {
  it.each([
    ["the booking page", "/p/1/bookings/99"],
    ["the Check-in page", "/p/1/checkin/99"],
  ])("%s explains the missing booking", async (_name, path) => {
    renderAt(path, { demo: "front_desk" });

    await screen.findByRole("heading", { name: "Booking not found" });
    screen.getByText(/so this booking is gone/);
    await followsLinkToToday();
  });

  it("an open booking page explains it as soon as an action fails", async () => {
    let reset = false;
    const gone = () => apiError(404, "BOOKING_NOT_FOUND", "Booking not found");
    renderAt("/p/1/bookings/1", {
      demo: "manager",
      routes: {
        [`GET ${BOOKINGS}/:bid`]: () => (reset ? gone() : json(200, ANN_AT_CEDAR)),
        [`POST ${BOOKINGS}/:bid/cancel`]: gone,
      },
    });
    await user.click(await screen.findByRole("button", { name: "Cancel booking" }));

    reset = true;
    await user.click(screen.getByRole("button", { name: "Confirm cancel" }));

    await screen.findByText(RESET);
    await followsLinkToToday();
  });

  it("the guest page explains the missing guest", async () => {
    renderAt("/p/1/guests/99", { demo: "viewer" });

    await screen.findByText(/so this guest is gone/);
    await followsLinkToToday();
  });

  it("the Cabins page explains it when an archive or an edit fails", async () => {
    const gone = () => apiError(404, "CABIN_NOT_FOUND", "Cabin not found");
    renderAt("/p/1/cabins", {
      demo: "manager",
      routes: { [`DELETE ${CABINS}/:cid`]: gone, [`PATCH ${CABINS}/:cid`]: gone },
    });
    await user.click(await screen.findByRole("button", { name: "Archive Birch" }));
    await user.click(screen.getByRole("button", { name: "Confirm archive Birch" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Cabin not found. The demo was probably reset while you were here, so this cabin is gone. Go to Today",
    );

    await user.click(screen.getByRole("button", { name: "Edit Cedar" }));
    const dialog = await screen.findByRole("dialog", { hidden: true });
    await user.type(within(dialog).getByLabelText("Name"), " 2");
    await user.click(within(dialog).getByRole("button", { name: "Save", hidden: true }));
    await within(dialog).findByText(/so this cabin is gone/);
    await user.click(within(dialog).getByRole("link", { name: "Go to Today", hidden: true }));
    await screen.findByRole("heading", { name: /^Today,/ });
  });

  it("the guest form explains it when saving fails", async () => {
    renderAt("/p/1/guests/1", {
      demo: "front_desk",
      routes: {
        [`PATCH ${GUESTS}/:gid`]: () => apiError(404, "GUEST_NOT_FOUND", "Guest not found"),
      },
    });
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { hidden: true });
    await user.type(within(dialog).getByLabelText("Phone"), "1");
    await user.click(within(dialog).getByRole("button", { name: "Save", hidden: true }));

    await within(dialog).findByText(/so this guest is gone/);
  });

  it("the bookings list explains a cabin filter whose cabin is gone", async () => {
    renderAt("/p/1/bookings?cabin_id=99", { demo: "viewer" });

    await screen.findByText(/so this cabin is gone/);
    await followsLinkToToday();
  });

  const CONFIRM = (cabin: number, guest: number) =>
    `/p/1/bookings/new?check_in=2027-02-01&check_out=2027-02-03&num_guests=1&cabin_id=${cabin}&guest_id=${guest}`;

  it("New booking goes back a step and explains the missing cabin", async () => {
    renderAt(CONFIRM(99, 1), { demo: "front_desk" });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Pick another cabin.");
    within(alert).getByText(/so this cabin is gone/);
    await followsLinkToToday();
  });

  it("New booking doesn't blame a reset when someone else booked the cabin", async () => {
    renderAt(CONFIRM(CEDAR.id, 1), {
      demo: "front_desk",
      routes: { [`GET ${AVAILABILITY}`]: () => json(200, []) },
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("isn't available for these dates any more");
    expect(screen.queryByText(RESET)).toBeNull();
  });

  it.each([
    ["CABIN_NOT_FOUND", /so this cabin is gone/],
    ["GUEST_NOT_FOUND", /so this guest is gone/],
  ])("Confirm booking explains %s", async (code, message) => {
    renderAt(CONFIRM(BIRCH.id, 1), {
      demo: "front_desk",
      routes: { [`POST ${BOOKINGS}`]: () => apiError(404, code, "Not found") },
    });
    await user.click(await screen.findByRole("button", { name: "Confirm booking" }));

    await screen.findByText(message);
  });

  it("Today explains a failed check-out and shows the new lists", async () => {
    const old = { ...ANN_AT_CEDAR, status: "checked_in" as const };
    const fresh = {
      ...ANN_AT_CEDAR,
      id: 200,
      guest: { id: 201, name: "New Arrival" },
    };
    let bookings: Booking[] = [old];
    renderAt("/p/1", {
      demo: "front_desk",
      routes: {
        [`GET ${TODAY}`]: () => json(200, todayFor(bookings, ANN_AT_CEDAR.check_in)),
        [`POST ${BOOKINGS}/:bid/check-out`]: () =>
          apiError(404, "BOOKING_NOT_FOUND", "Booking not found"),
      },
    });
    await user.click(await screen.findByRole("button", { name: "Check out" }));

    bookings = [fresh];
    await user.click(screen.getByRole("button", { name: "Confirm check-out" }));

    await screen.findByText("New Arrival");
    expect(screen.getByRole("alert").textContent).toBe(
      "Ann Archer's booking is gone: the demo was reset while you were here. Today now shows the new bookings.",
    );
  });

  it("Today doesn't claim a check-out when a refresh lost the guest", async () => {
    let bookings = [{ ...ANN_AT_CEDAR, status: "checked_in" as const }];
    const { queryClient } = renderAt("/p/1", {
      demo: "front_desk",
      routes: { [`GET ${TODAY}`]: () => json(200, todayFor(bookings, ANN_AT_CEDAR.check_in)) },
    });
    await user.click(await screen.findByRole("button", { name: "Check out" }));

    bookings = [];
    await act(() => queryClient.refetchQueries());

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Ann Archer is no longer in Cedar: another visitor checked them out, or the demo was reset.",
    );
  });

  it("says nothing about a demo to real users", async () => {
    renderAt("/p/1/bookings/99");

    await screen.findByRole("heading", { name: "Booking not found" });
    expect(screen.queryByText(/demo/i)).toBeNull();
    screen.getByRole("link", { name: "← Bookings" });
  });
});

describe("changing roles", () => {
  it("shows nothing of the previous role, not even while loading", async () => {
    const answer = gate();
    let viewerAsked = false;
    const { session, queryClient } = renderAt("/p/1", {
      demo: "owner",
      routes: {
        // The same address for every role: exactly what a stale cache would hide.
        [`GET ${ACCESS}`]: async () => {
          const role = session.demoRole ?? "owner";
          if (role === "viewer") {
            viewerAsked = true;
            await answer.done;
          }
          return json(200, accessFor(role));
        },
      },
    });
    await screen.findByRole("link", { name: "Settings" });
    await screen.findByRole("link", { name: "Check in" });
    screen.getByText("Demo owner");

    await user.click(screen.getByRole("button", { name: "Log out" }));
    const button = await tryAs("Viewer");
    // Nothing of the hotel is left in memory, whoever comes next.
    const cached = queryClient.getQueryCache().getAll();
    expect(cached.filter((q) => q.queryKey[0] === "properties")).toEqual([]);
    await enabled(button);
    await user.click(button);

    await screen.findByText("Loading property…");
    await waitFor(() => expect(viewerAsked).toBe(true));
    screen.getByText("Demo viewer");
    expect(screen.queryByText("Demo owner")).toBeNull();
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Check in" })).toBeNull();

    answer.open();
    await screen.findByRole("heading", { name: /^Today,/ });
    screen.getByText("Ann Archer");
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Check in" })).toBeNull();
  });

  it("a normal login after a failed demo goes to the user's own page", async () => {
    const me = flakyMe();
    const { session } = renderAt("/login", {
      demo: "logged out",
      routes: { [ME]: (init) => me.route(init, session.user) },
    });
    const button = await tryAs("Owner");
    await enabled(button);
    await user.click(button);
    await screen.findByRole("alert");

    me.broken = false;
    await logInAsAda();

    await screen.findByRole("heading", { name: "Your properties" });
  });
});
