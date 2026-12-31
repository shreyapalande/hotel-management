// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callsTo, json, queriesTo, type fakeBackend, type Route } from "../../test/fakeBackend";
import { errorOf } from "../../test/form";
import { apiError, BIRCH, CABINS, manyCabins, pageOf, renderAt } from "../../test/propertyBackend";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => vi.unstubAllGlobals());

/** The query of the latest cabin list request. */
function lastList(fetchMock: ReturnType<typeof fakeBackend>): URLSearchParams | undefined {
  return queriesTo(fetchMock, "GET", CABINS).at(-1);
}

function callsWith(fetchMock: ReturnType<typeof fakeBackend>, method: string, path: string) {
  return callsTo(fetchMock, path).filter((init) => init.method === method);
}

/** A property without cabins (pageOf keeps the page the request asked for). */
const emptyList: Record<string, Route> = {
  [`GET ${CABINS}`]: (_init, _params, query) => json(200, pageOf([], query)),
};

describe("Cabins list", () => {
  it("sorts by price, then by price descending", async () => {
    const { fetchMock } = renderAt("/p/1/cabins", { role: "viewer" });
    await screen.findByRole("cell", { name: "Birch" });

    await user.click(screen.getByRole("button", { name: "Price" }));
    await waitFor(() => expect(lastList(fetchMock)?.get("sort")).toBe("price"));

    await user.click(screen.getByRole("button", { name: "Price" }));
    await waitFor(() => expect(lastList(fetchMock)?.get("sort")).toBe("-price"));
  });

  it("goes back to page 1 when a filter changes", async () => {
    const { fetchMock } = renderAt("/p/1/cabins?page=2", {
      role: "viewer",
      routes: {
        [`GET ${CABINS}`]: (_init, _params, query) => json(200, pageOf(manyCabins(25), query)),
      },
    });
    await screen.findByRole("cell", { name: "Cabin 21" });
    expect(lastList(fetchMock)?.get("page")).toBe("2");

    await user.selectOptions(screen.getByRole("combobox", { name: /status/i }), "archived");

    await waitFor(() => expect(lastList(fetchMock)?.get("status")).toBe("archived"));
    expect(lastList(fetchMock)?.get("page")).toBe("1");
  });
});

describe("Cabins empty states", () => {
  it("tells no active cabins apart from no matches", async () => {
    const { fetchMock } = renderAt("/p/1/cabins", { role: "viewer", routes: emptyList });

    await screen.findByRole("heading", { name: "No active cabins" });
    await user.click(screen.getByRole("button", { name: "Show archived" }));

    await screen.findByRole("heading", { name: "No cabins match these filters" });
    expect(lastList(fetchMock)?.get("status")).toBe("archived");

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByRole("heading", { name: "No active cabins" });
  });

  it("links a page past the end to the last page", async () => {
    const { fetchMock } = renderAt("/p/1/cabins?page=3", { role: "viewer" });

    // Two cabins on page 1: page 3 is empty, but there are cabins.
    await screen.findByRole("heading", { name: "This page is empty" });
    expect(screen.queryByRole("heading", { name: "No active cabins" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Go to page 1" }));

    await screen.findByRole("cell", { name: "Birch" });
    expect(lastList(fetchMock)?.get("page")).toBe("1");
  });
});

describe("Cabin form", () => {
  it("shows a taken name under Name", async () => {
    renderAt("/p/1/cabins", {
      role: "manager",
      routes: {
        [`POST ${CABINS}`]: () =>
          apiError(409, "CABIN_NAME_TAKEN", "A cabin with this name already exists"),
      },
    });
    await screen.findByRole("cell", { name: "Birch" });

    await user.click(screen.getByRole("button", { name: "New cabin" }));
    await user.type(screen.getByLabelText("Name"), "Birch");
    await user.type(screen.getByLabelText("Price"), "100");
    await user.click(screen.getByRole("button", { name: "Create cabin" }));

    await waitFor(() => expect(errorOf("Name")).toBe("A cabin with this name already exists"));
    // The form stays open to fix it.
    expect(screen.getByRole("dialog", { name: "New cabin" })).toBeDefined();
  });

  it("goes to the field the server refused, which may be scrolled out of sight", async () => {
    renderAt("/p/1/cabins", {
      routes: {
        [`POST ${CABINS}`]: () =>
          apiError(409, "CABIN_NAME_TAKEN", "A cabin with this name already exists"),
      },
    });
    await user.click(await screen.findByRole("button", { name: "New cabin" }));
    await user.type(screen.getByLabelText("Name"), "Birch");
    await user.type(screen.getByLabelText("Price"), "100");
    await user.click(screen.getByRole("button", { name: "Create cabin" }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Name")));
  });

  it("shows any other failure next to the pinned buttons", async () => {
    renderAt("/p/1/cabins", {
      routes: { [`POST ${CABINS}`]: () => apiError(500, "INTERNAL_ERROR", "Something went wrong") },
    });
    await user.click(await screen.findByRole("button", { name: "New cabin" }));
    await user.type(screen.getByLabelText("Name"), "Oak");
    await user.type(screen.getByLabelText("Price"), "100");
    await user.click(screen.getByRole("button", { name: "Create cabin" }));

    const bar = (await screen.findByRole("alert")).parentElement;
    expect(bar?.contains(screen.getByRole("button", { name: "Create cabin" }))).toBe(true);
    expect(bar?.contains(screen.getByLabelText("Name"))).toBe(false);
  });

  it("closes an unchanged edit without a request", async () => {
    const { fetchMock } = renderAt("/p/1/cabins", { role: "manager" });
    await screen.findByRole("cell", { name: "Birch" });

    await user.click(screen.getByRole("button", { name: "Edit Birch" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(callsWith(fetchMock, "PATCH", `${CABINS}/${BIRCH.id}`)).toHaveLength(0);
  });
});

describe("Archiving a cabin", () => {
  it("asks first, and Cancel sends nothing", async () => {
    const { fetchMock } = renderAt("/p/1/cabins", { role: "manager" });
    await screen.findByRole("cell", { name: "Birch" });

    await user.click(screen.getByRole("button", { name: "Archive Birch" }));
    // One click only asks.
    expect(screen.getByRole("button", { name: "Confirm archive Birch" })).toBeDefined();
    expect(callsWith(fetchMock, "DELETE", `${CABINS}/${BIRCH.id}`)).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("button", { name: "Confirm archive Birch" })).toBeNull();
    expect(screen.getByRole("button", { name: "Archive Birch" })).toBeDefined();
    expect(callsWith(fetchMock, "DELETE", `${CABINS}/${BIRCH.id}`)).toHaveLength(0);
  });
});
