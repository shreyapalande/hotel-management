// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Role } from "../../api/types";
import { ANN_AT_CEDAR, BOOKINGS, renderAt } from "../../test/propertyBackend";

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
