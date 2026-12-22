// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ACCESS, apiError, renderAt } from "../../test/propertyBackend";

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
  });
});
