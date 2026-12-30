// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { gate, PROPERTIES } from "../../test/authBackend";
import { json } from "../../test/fakeBackend";
import { ACCESS, accessFor, apiError, LODGE, renderAt } from "../../test/propertyBackend";

afterEach(() => vi.unstubAllGlobals());

describe("Property layout", () => {
  it("shows Property not found for /p/abc without asking the server", async () => {
    const { fetchMock } = renderAt("/p/abc");

    await screen.findByText("Property not found");
    // No property's /me was requested (users/me, the session check, is fine).
    const paths = fetchMock.mock.calls.map(([input]) => String(input));
    expect(paths.filter((p) => /^\/api\/v1\/properties\/.*\/me$/.test(p))).toEqual([]);
  });

  it("shows Property not found when /me answers 404", async () => {
    renderAt("/p/1", {
      routes: {
        [`GET ${ACCESS}`]: () => apiError(404, "PROPERTY_NOT_FOUND", "Property not found"),
      },
    });

    await screen.findByText("Property not found");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    // No hotel to show, but there's still a way out.
    screen.getByRole("link", { name: "Cabins" });
    screen.getByRole("button", { name: "Log out" });
    expect(screen.queryByRole("navigation", { name: "Property" })).toBeNull();
  });

  // getByRole fails on a second match: the sidebar and the phone bars are one copy.
  it("has one heading, switcher, nav and Log out", async () => {
    renderAt("/p/1", {
      role: "manager",
      routes: {
        [`GET ${PROPERTIES}`]: () =>
          json(200, [
            { ...LODGE, role: "manager" },
            { id: 2, name: "Hilltop Inn", role: "viewer" },
          ]),
      },
    });

    await screen.findByRole("heading", { level: 1, name: LODGE.name });
    screen.getByRole("combobox", { name: "Switch property" });
    screen.getByRole("button", { name: "Log out" });
    const nav = screen.getByRole("navigation", { name: "Property" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Today", "Bookings", "Cabins", "Guests", "Team", "Settings"]);
    expect(within(nav).getByRole("link", { current: "page" }).textContent).toBe("Today");
  });

  it("keeps the same Log out button while the hotel loads", async () => {
    const loading = gate();
    renderAt("/p/1", {
      routes: {
        [`GET ${ACCESS}`]: async () => {
          await loading.done;
          return json(200, accessFor("viewer"));
        },
      },
    });

    await screen.findByText("Loading property…");
    const logout = screen.getByRole("button", { name: "Log out" });
    loading.open();
    await screen.findByRole("navigation", { name: "Property" });
    // The same element, not a new one: the frame wasn't rebuilt.
    expect(screen.getByRole("button", { name: "Log out" })).toBe(logout);
  });
});
