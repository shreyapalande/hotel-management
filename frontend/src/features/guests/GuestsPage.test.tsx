// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callsTo, json, queriesTo, type fakeBackend } from "../../test/fakeBackend";
import { ANN, bodyOf, GUESTS, manyGuests, pageOf, renderAt } from "../../test/propertyBackend";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => vi.unstubAllGlobals());

/** The q of every guest list request that had one, oldest first. */
function searches(fetchMock: ReturnType<typeof fakeBackend>): string[] {
  return queriesTo(fetchMock, "GET", GUESTS)
    .map((query) => query.get("q"))
    .filter((q) => q !== null);
}

/** The browser's Back button, for the test router. */
function BackButton() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      Browser back
    </button>
  );
}

function searchBox(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("searchbox", { name: /search/i });
}

describe("Front desk", () => {
  it("can add guests", async () => {
    renderAt("/p/1/guests", { role: "front_desk" });

    // A real guest: the list loaded before we look at the buttons.
    await screen.findByRole("link", { name: "Ann Archer" });
    expect(screen.getByRole("button", { name: "New guest" })).toBeDefined();
  });

  it("cannot add or change cabins", async () => {
    renderAt("/p/1/cabins", { role: "front_desk" });

    // Wait for Birch: before the rows arrive, every button is "missing".
    const table = await screen.findByRole("table");
    within(table).getByText("Birch");

    expect(screen.queryByRole("button", { name: "New cabin" })).toBeNull();
    // One Edit and one Archive per row would be there: none at all.
    expect(screen.queryAllByRole("button", { name: /^edit/i })).toHaveLength(0);
    expect(screen.queryAllByRole("button", { name: /^archive/i })).toHaveLength(0);
  });
});

describe("Guest search", () => {
  it("sends one search after typing stops, and keeps what was typed", async () => {
    const { fetchMock } = renderAt("/p/1/guests", { role: "viewer" });
    await screen.findByRole("link", { name: "Ann Archer" });

    await user.type(searchBox(), "ann");
    // Right after typing, before the 300 ms pass.
    expect(searchBox().value).toBe("ann");

    // One request for "ann": none for "a" or "an".
    await waitFor(() => expect(searches(fetchMock)).toEqual(["ann"]));
    // The search came back through the URL and the box still holds it.
    expect(searchBox().value).toBe("ann");
    await waitFor(() => expect(screen.queryByRole("link", { name: "Bob Baker" })).toBeNull());
  });

  it("shows the search again after Clear search and Back", async () => {
    renderAt("/p/1/guests", { role: "viewer", extra: <BackButton /> });
    await screen.findByRole("link", { name: "Ann Archer" });

    // Clear search is in the "no match" message, so search for no one.
    await user.type(searchBox(), "zzz");
    await screen.findByRole("heading", { name: "No guests match “zzz”" });

    // Typing replaced the history entry; Clear search adds one.
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await screen.findByRole("link", { name: "Ann Archer" });
    expect(searchBox().value).toBe("");

    await user.click(screen.getByRole("button", { name: "Browser back" }));

    await screen.findByRole("heading", { name: "No guests match “zzz”" });
    expect(searchBox().value).toBe("zzz");
    // Longer than the 300 ms: the box doesn't clear the search on its own.
    // (The page, not the requests: the cleared list may come from the cache.)
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(searchBox().value).toBe("zzz");
    expect(screen.getByRole("heading", { name: "No guests match “zzz”" })).toBeDefined();
  });

  it("starts a search from page 1", async () => {
    const { fetchMock } = renderAt("/p/1/guests?page=2", {
      role: "viewer",
      routes: {
        [`GET ${GUESTS}`]: (_init, _params, query) => json(200, pageOf(manyGuests(25), query)),
      },
    });
    await screen.findByRole("link", { name: "Guest 21" });

    await user.type(searchBox(), "guest");

    await waitFor(() => expect(searches(fetchMock)).toEqual(["guest"]));
    expect(queriesTo(fetchMock, "GET", GUESTS).at(-1)?.get("page")).toBe("1");
  });
});

describe("Guests empty states", () => {
  it("says no guest matches, and Clear search empties the box", async () => {
    renderAt("/p/1/guests?q=zzz", { role: "viewer" });

    await screen.findByRole("heading", { name: "No guests match “zzz”" });
    expect(searchBox().value).toBe("zzz");

    await user.click(screen.getByRole("button", { name: "Clear search" }));

    await screen.findByRole("link", { name: "Ann Archer" });
    expect(searchBox().value).toBe("");
  });

  it("says there are no guests yet", async () => {
    renderAt("/p/1/guests", {
      role: "viewer",
      routes: { [`GET ${GUESTS}`]: (_init, _params, query) => json(200, pageOf([], query)) },
    });

    await screen.findByRole("heading", { name: "No guests yet" });
    expect(screen.queryByRole("heading", { name: /no guests match/i })).toBeNull();
  });
});

describe("Guest page", () => {
  it("sends null when a phone number is cleared", async () => {
    const { fetchMock } = renderAt(`/p/1/guests/${ANN.id}`, { role: "front_desk" });
    await screen.findByRole("heading", { name: "Ann Archer" });

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.clear(screen.getByLabelText("Phone"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    const patches = () =>
      callsTo(fetchMock, `${GUESTS}/${ANN.id}`).filter((init) => init.method === "PATCH");
    await waitFor(() => expect(patches()).toHaveLength(1));
    // Only the changed field, and null rather than "": the phone is removed.
    expect(bodyOf(patches()[0])).toEqual({ phone: null });
  });
});
