// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bookingKeys } from "../../api/bookings";
import type { Booking, Role } from "../../api/types";
import { buttonClass, emberOutlineButtonClass } from "../../components/buttonStyles";
import { json } from "../../test/fakeBackend";
import {
  ANN_AT_CEDAR,
  apiError,
  BOOKINGS,
  DESK_TIME,
  LODGE_PATH,
  renderAt,
  TODAY,
} from "../../test/propertyBackend";

afterEach(() => vi.unstubAllGlobals());

// Ann at Cedar: unconfirmed, so a role with booking.cancel may cancel it.
const DETAIL = `/p/1/bookings/${ANN_AT_CEDAR.id}`;

function cancelPosts(fetchMock: ReturnType<typeof renderAt>["fetchMock"]) {
  return fetchMock.mock.calls.filter(([input]) => String(input).endsWith("/cancel"));
}

describe("Booking detail", () => {
  it.each<[Role, boolean]>([
    ["manager", true],
    ["front_desk", false],
    ["viewer", false],
  ])("%s sees Cancel booking: %s", async (role, sees) => {
    renderAt(DETAIL, { role });

    // Loaded: the guest's name links to the guest
    expect(await screen.findByRole("link", { name: "Ann Archer" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel booking" }) !== null).toBe(sees);
  });

  it("shows the hotel's check-in and check-out times", async () => {
    renderAt(DETAIL, { role: "viewer" });

    expect(await screen.findByText("Check-in from 15:00")).toBeTruthy();
    expect(screen.getByText("Check-out by 11:00")).toBeTruthy();
  });

  it("still shows the booking when the property can't be loaded", async () => {
    renderAt(DETAIL, {
      routes: { [`GET ${LODGE_PATH}`]: () => apiError(500, "INTERNAL_ERROR", "Oops") },
    });

    expect(await screen.findByRole("link", { name: "Ann Archer" })).toBeTruthy();
    expect(screen.queryByText(/Check-in from/)).toBeNull();
  });

  it("asks before cancelling, and backing out sends nothing", async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderAt(DETAIL, { role: "manager" });

    await user.click(await screen.findByRole("button", { name: "Cancel booking" }));
    // Asked, not sent
    expect(screen.getByRole("button", { name: "Confirm cancel" })).toBeTruthy();
    expect(cancelPosts(fetchMock)).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Keep booking" }));

    expect(screen.queryByRole("button", { name: "Confirm cancel" })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeTruthy();
    expect(cancelPosts(fetchMock)).toHaveLength(0);
  });

  it("cancels after Confirm cancel", async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderAt(DETAIL, { role: "manager" });

    await user.click(await screen.findByRole("button", { name: "Cancel booking" }));
    await user.click(screen.getByRole("button", { name: "Confirm cancel" }));

    expect(cancelPosts(fetchMock).map(([input]) => String(input))).toEqual([
      `${BOOKINGS}/${ANN_AT_CEDAR.id}/cancel`,
    ]);
  });
});

describe("Check in and check out on the booking", () => {
  const staying: Booking = { ...ANN_AT_CEDAR, status: "checked_in", checked_in_at: DESK_TIME };

  // Ann's stay is 5 to 8 January.
  it.each<[string, Role, Booking["status"], string, boolean, boolean]>([
    ["the day before", "front_desk", "unconfirmed", "2027-01-04", false, false],
    ["the first day", "front_desk", "unconfirmed", "2027-01-05", true, false],
    ["the last night", "front_desk", "unconfirmed", "2027-01-07", true, false],
    ["the check-out day", "front_desk", "unconfirmed", "2027-01-08", false, false],
    ["checked in", "front_desk", "checked_in", "2027-01-06", false, true],
    ["checked in, overdue", "front_desk", "checked_in", "2027-01-09", false, true],
    ["checked out", "front_desk", "checked_out", "2027-01-06", false, false],
    ["cancelled", "front_desk", "cancelled", "2027-01-06", false, false],
    ["a viewer, first day", "viewer", "unconfirmed", "2027-01-05", false, false],
    ["a viewer, checked in", "viewer", "checked_in", "2027-01-06", false, false],
  ])("%s", async (_name, role, status, today, checkIn, checkOut) => {
    const { queryClient } = renderAt(DETAIL, {
      role,
      lodge: { bookings: [{ ...ANN_AT_CEDAR, status }], today },
    });
    await screen.findByRole("link", { name: "Ann Archer" });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0)); // the hotel's date too

    expect(screen.queryByRole("link", { name: "Check in" }) !== null).toBe(checkIn);
    expect(screen.queryByRole("button", { name: "Check out" }) !== null).toBe(checkOut);
  });

  it("puts Check in before the details and Cancel booking after them", async () => {
    renderAt(DETAIL, { role: "manager", lodge: { bookings: [ANN_AT_CEDAR], today: "2027-01-05" } });

    const checkIn = await screen.findByRole("link", { name: "Check in" });
    const guest = screen.getByRole("link", { name: "Ann Archer" });
    const cancel = screen.getByRole("button", { name: "Cancel booking" });
    // The order in the page is the order of the Tab key.
    const inOrder = [...document.querySelectorAll("a, button")].filter((e) =>
      [checkIn, guest, cancel].includes(e as HTMLElement),
    );
    expect(inOrder).toEqual([checkIn, guest, cancel]);
  });

  it.each([
    ["still has nights left", "2027-01-07", buttonClass],
    ["leaves today", "2027-01-08", emberOutlineButtonClass],
    ["is overdue", "2027-01-09", emberOutlineButtonClass],
  ])("Check out has Today's look when the guest %s", async (_case, today, look) => {
    renderAt(DETAIL, { role: "front_desk", lodge: { bookings: [staying], today } });

    expect((await screen.findByRole("button", { name: "Check out" })).className).toBe(look);
  });

  it("checks out, and shows the times on the hotel's clock", async () => {
    const user = userEvent.setup();
    renderAt(DETAIL, { role: "front_desk", lodge: { bookings: [staying] } });
    // 20:42 in London. The computer is in New York, where it is 3:42 PM.
    expect(await screen.findByText(/^Jan 5, 2027, 8:42\sPM$/)).toBeTruthy();

    await user.click(await screen.findByRole("button", { name: "Check out" }));
    expect(screen.getByText(/booked until Jan 8, 2027/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Confirm check-out" }));

    expect(await screen.findByText("Checked out", { selector: "span" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when a colleague checks the guest out while I am asked", async () => {
    const user = userEvent.setup();
    let current = staying;
    const { queryClient } = renderAt(DETAIL, {
      role: "front_desk",
      lodge: { bookings: [staying] },
      routes: { [`GET ${BOOKINGS}/:bid`]: () => json(200, current) },
    });
    await user.click(await screen.findByRole("button", { name: "Check out" }));

    current = { ...staying, status: "checked_out", checked_out_at: DESK_TIME };
    await queryClient.refetchQueries({ queryKey: bookingKeys.all(1) });

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Ann Archer was already checked out of Cedar.",
    );
  });

  it("offers neither when the hotel's date can't be loaded", async () => {
    renderAt(DETAIL, {
      routes: { [`GET ${TODAY}`]: () => apiError(500, "INTERNAL_ERROR", "Oops") },
    });

    await screen.findByText(/check-in and check-out aren't offered/);
    expect(screen.queryByRole("link", { name: "Check in" })).toBeNull();
  });
});
