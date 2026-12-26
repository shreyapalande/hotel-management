// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { json, queriesTo } from "../../test/fakeBackend";
import {
  ANN_AT_CEDAR,
  apiError,
  availabilityFor,
  AVAILABILITY,
  BOOKINGS,
  bodyOf,
  CEDAR,
  renderAt,
} from "../../test/propertyBackend";

afterEach(() => vi.unstubAllGlobals());

const NEW = "/p/1/bookings/new";
// Opens straight on Confirm: Cedar (cabin 2) for Ann (guest 1)
const CONFIRM_URL = `${NEW}?check_in=2027-01-05&check_out=2027-01-08&num_guests=2&cabin_id=2&guest_id=1`;

/** The current URL, so a test can see what the page wrote into it. */
function CurrentUrl() {
  const location = useLocation();
  return <output data-testid="url">{location.pathname + location.search}</output>;
}
const currentUrl = () => screen.getByTestId("url").textContent ?? "";

/** The init of every POST /bookings, oldest first. */
function bookingPosts(fetchMock: ReturnType<typeof renderAt>["fetchMock"]): RequestInit[] {
  return fetchMock.mock.calls
    .filter(([input, init]) => String(input) === BOOKINGS && init?.method === "POST")
    .map(([, init]) => init ?? {});
}

describe("New booking", () => {
  it("goes back to the cabins and keeps the guest when the cabin was just taken", async () => {
    const user = userEvent.setup();
    renderAt(CONFIRM_URL, {
      role: "front_desk",
      routes: {
        [`POST ${BOOKINGS}`]: () => apiError(409, "BOOKING_OVERLAP", "Already booked"),
      },
    });

    // Confirm, and the server says Cedar was taken a moment ago
    await user.click(await screen.findByRole("button", { name: "Confirm booking" }));

    // The message appears
    expect(await screen.findByText(/cedar was just booked/i)).toBeTruthy();

    // The cabins are back: pick Birch instead
    await user.click(await screen.findByRole("button", { name: "Choose Birch" }));

    // Straight back on Confirm: Ann is still chosen, no guest step in between
    expect(await screen.findByRole("button", { name: "Confirm booking" })).toBeTruthy();
    expect(screen.getByText(/ann archer/i)).toBeTruthy();
  });

  it("opens the new booking, not 'isn't available', once the cabin is booked", async () => {
    const user = userEvent.setup();
    let booked = false;
    renderAt(CONFIRM_URL, {
      role: "front_desk",
      extra: <CurrentUrl />,
      routes: {
        // Like the server: once booked, Cedar isn't free for these dates any more.
        [`GET ${AVAILABILITY}`]: (_init, _params, query) =>
          json(
            200,
            availabilityFor(query).filter((a) => !(booked && a.cabin.id === CEDAR.id)),
          ),
        [`POST ${BOOKINGS}`]: () => {
          booked = true;
          return json(201, { ...ANN_AT_CEDAR, id: 3 });
        },
        [`GET ${BOOKINGS}/:bid`]: () => json(200, { ...ANN_AT_CEDAR, id: 3 }),
      },
    });

    await user.click(await screen.findByRole("button", { name: "Confirm booking" }));

    // The booking's own page (its status badge), and nothing sent us back
    expect(await screen.findByText("Unconfirmed")).toBeTruthy();
    expect(currentUrl()).toBe("/p/1/bookings/3");
    expect(screen.queryByText(/isn't available/i)).toBeNull();
  });

  it("sends exactly the booking's fields on Confirm, and no price", async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderAt(`${CONFIRM_URL}&has_breakfast=true`, { role: "front_desk" });

    await user.type(await screen.findByLabelText("Notes (optional)"), "Late arrival");
    await user.click(screen.getByRole("button", { name: "Confirm booking" }));

    await waitFor(() => expect(bookingPosts(fetchMock)).toHaveLength(1));
    // toEqual on the whole body: an extra field (a price) fails it too.
    expect(bodyOf(bookingPosts(fetchMock)[0])).toEqual({
      cabin_id: 2,
      guest_id: 1,
      check_in: "2027-01-05",
      check_out: "2027-01-08",
      num_guests: 2,
      has_breakfast: true,
      notes: "Late arrival",
    });
  });

  it("sends one request for two quick clicks on Confirm", async () => {
    const user = userEvent.setup();
    let answer!: () => void;
    const { fetchMock } = renderAt(CONFIRM_URL, {
      role: "front_desk",
      routes: {
        // Held open until the test answers, like a slow network.
        [`POST ${BOOKINGS}`]: () =>
          new Promise<Response>((resolve) => {
            answer = () => resolve(apiError(409, "BOOKING_OVERLAP", "Already booked"));
          }),
      },
    });

    const confirm = await screen.findByRole("button", { name: "Confirm booking" });
    await user.dblClick(confirm);

    expect(bookingPosts(fetchMock)).toHaveLength(1);
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    answer();
    expect(await screen.findByText(/cedar was just booked/i)).toBeTruthy();
    expect(bookingPosts(fetchMock)).toHaveLength(1);
  });

  it("clears the cabin when the dates change, and keeps the guest", async () => {
    const user = userEvent.setup();
    renderAt(CONFIRM_URL, { role: "front_desk", extra: <CurrentUrl /> });

    await screen.findByRole("button", { name: "Confirm booking" });
    await user.click(screen.getByRole("button", { name: "Change" }));

    // The form starts from the old dates; move check-out one day later
    const checkOut = await screen.findByLabelText("Check-out");
    expect((checkOut as HTMLInputElement).value).toBe("2027-01-08");
    await user.clear(checkOut);
    await user.type(checkOut, "2027-01-09");
    await user.click(screen.getByRole("button", { name: "Find cabins" }));

    // Back on the cabins, not on Confirm with Cedar
    expect(await screen.findByRole("button", { name: "Choose Cedar" })).toBeTruthy();
    expect(currentUrl()).not.toContain("cabin_id");
    expect(currentUrl()).toContain("check_out=2027-01-09");
    expect(currentUrl()).toContain("guest_id=1");
  });

  it("keeps the cabin and guest when only breakfast changes", async () => {
    const user = userEvent.setup();
    renderAt(CONFIRM_URL, { role: "front_desk", extra: <CurrentUrl /> });

    await screen.findByRole("button", { name: "Confirm booking" });
    await user.click(screen.getByRole("button", { name: "Change" }));

    // Dates and guests stay as they were; only breakfast is ticked
    const breakfast = await screen.findByRole("checkbox", { name: "Breakfast" });
    expect((breakfast as HTMLInputElement).checked).toBe(false);
    await user.click(breakfast);
    await user.click(screen.getByRole("button", { name: "Find cabins" }));

    // Breakfast only changes the price: straight back on Confirm, with it
    expect(await screen.findByRole("button", { name: "Confirm booking" })).toBeTruthy();
    expect(currentUrl()).toContain("cabin_id=2");
    expect(currentUrl()).toContain("guest_id=1");
    expect(currentUrl()).toContain("has_breakfast=true");
    expect(screen.getByText("$90.00")).toBeTruthy(); // 15 x 3 nights x 2 guests
  });
});

describe("New booking from a URL", () => {
  const DATES = "check_in=2027-01-05&check_out=2027-01-08";

  it.each([
    ["Dates", "", "Check-in"],
    ["Cabin", `?${DATES}`, "Choose Birch"],
    ["Guest", `?${DATES}&cabin_id=2`, "Choose Ann Archer"],
    ["Confirm", `?${DATES}&cabin_id=2&guest_id=1`, "Confirm booking"],
  ])("opens straight on %s", async (step, search, shows) => {
    renderAt(`${NEW}${search}`, { role: "front_desk" });

    expect(await screen.findByRole("listitem", { current: "step" })).toHaveProperty(
      "textContent",
      expect.stringContaining(step),
    );
    if (step === "Dates") {
      expect(await screen.findByLabelText(shows)).toBeTruthy();
    } else {
      expect(await screen.findByRole("button", { name: shows })).toBeTruthy();
    }
  });

  it.each([
    ["a check-in that isn't a date", "check_in=banana&check_out=2027-01-08&cabin_id=2&guest_id=1"],
    ["check-out before check-in", "check_in=2027-01-08&check_out=2027-01-05&cabin_id=2&guest_id=1"],
    ["check-out on check-in", "check_in=2027-01-05&check_out=2027-01-05&cabin_id=2&guest_id=1"],
  ])("falls back to the dates step for %s", async (_case, search) => {
    renderAt(`${NEW}?${search}`, { role: "front_desk" });

    expect(await screen.findByLabelText("Check-in")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm booking" })).toBeNull();
  });

  it.each([
    ["a cabin_id that isn't a number", `cabin_id=abc&guest_id=1`, "Choose Birch"],
    ["a guest_id of 0", `cabin_id=2&guest_id=0`, "Choose Ann Archer"],
  ])("falls back one step for %s", async (_case, ids, shows) => {
    renderAt(`${NEW}?${DATES}&${ids}`, { role: "front_desk" });

    expect(await screen.findByRole("button", { name: shows })).toBeTruthy();
  });

  it.each(["-3", "abc", "2.5"])("asks for 1 guest when num_guests is %s", async (guests) => {
    const { fetchMock } = renderAt(`${NEW}?${DATES}&num_guests=${guests}`, {
      role: "front_desk",
    });

    await screen.findByRole("button", { name: "Choose Birch" });
    expect(queriesTo(fetchMock, "GET", AVAILABILITY).at(-1)?.get("num_guests")).toBe("1");
  });
});
