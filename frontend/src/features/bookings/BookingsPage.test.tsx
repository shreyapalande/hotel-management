// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queriesTo } from "../../test/fakeBackend";
import { BOOKINGS, renderAt } from "../../test/propertyBackend";

afterEach(() => vi.unstubAllGlobals());

describe("Bookings list", () => {
  it("asks for page 1 when the status filter changes on page 2", async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderAt("/p/1/bookings?page=2");

    await waitFor(() =>
      expect(queriesTo(fetchMock, "GET", BOOKINGS).at(-1)?.get("page")).toBe("2"),
    );
    await user.selectOptions(screen.getByLabelText("Status"), "cancelled");

    await waitFor(() =>
      expect(queriesTo(fetchMock, "GET", BOOKINGS).at(-1)?.get("status")).toBe("cancelled"),
    );
    expect(queriesTo(fetchMock, "GET", BOOKINGS).at(-1)?.get("page")).toBe("1");
  });

  it("shows New booking to the front desk", async () => {
    renderAt("/p/1/bookings", { role: "front_desk" });

    expect(await screen.findByRole("link", { name: "Ann Archer" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "New booking" })).toBeTruthy();
  });

  it("hides New booking from a viewer", async () => {
    renderAt("/p/1/bookings", { role: "viewer" });

    expect(await screen.findByRole("link", { name: "Ann Archer" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "New booking" })).toBeNull();
  });
});
