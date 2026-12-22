// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gate } from "../../test/authBackend";
import { callsTo, json, type fakeBackend } from "../../test/fakeBackend";
import {
  apiError,
  bodyOf,
  CREATED_TOKEN,
  INVITATIONS,
  MEMBERS,
  renderAt,
  VERA,
} from "../../test/propertyBackend";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => vi.unstubAllGlobals());

const VERA_PATH = `${MEMBERS}/${VERA.user_id}`;

/** The calls to `path` made with `method`. */
function callsWith(
  fetchMock: ReturnType<typeof fakeBackend>,
  method: string,
  path: string,
): RequestInit[] {
  return callsTo(fetchMock, path).filter((init) => init.method === method);
}

/** The error message linked to a field with aria-describedby, or null. */
function errorOf(label: string): string | null {
  const id = screen.getByLabelText(label).getAttribute("aria-describedby");
  return id === null ? null : (document.getElementById(id)?.textContent ?? null);
}

describe("Team page", () => {
  it("shows a Viewer no team controls and never asks for invitations", async () => {
    const { fetchMock } = renderAt("/p/1/members", { role: "viewer" });

    // findByRole waits for the members to load; getBy/queryBy don't.
    const table = await screen.findByRole("table");

    // Real data arrived, so the "no controls" checks below aren't passing on an empty table.
    within(table).getByText("Vera Viewer"); // throws if missing

    // Inside the table: the header's property switcher is also a <select>.
    expect(within(table).queryAllByRole("combobox")).toHaveLength(0);
    expect(within(table).queryByRole("button", { name: /remove/i })).toBeNull();

    expect(screen.queryByRole("button", { name: /invite/i })).toBeNull();

    // InviteSection isn't mounted, so its list query (a 403 for a viewer) is never sent.
    expect(callsTo(fetchMock, INVITATIONS)).toHaveLength(0);
  });

  it("offers a Manager only the roles below theirs, and only on lower members", async () => {
    renderAt("/p/1/members", { role: "manager" });

    // Waits for the members, and proves they loaded.
    const picker = await screen.findByRole("combobox", { name: "Role of Vera Viewer" });
    const options = within(picker).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Front desk", "Viewer"]);

    for (const name of [/Olivia Owner/, /Ada Lovelace/]) {
      const row = screen.getByRole("row", { name });
      expect(within(row).queryByRole("combobox")).toBeNull();
      expect(within(row).queryByRole("button", { name: /remove/i })).toBeNull();
    }
  });

  it("sends one role change and locks the picker while it saves", async () => {
    const saving = gate();
    const { fetchMock } = renderAt("/p/1/members", {
      role: "owner",
      routes: {
        [`PATCH ${MEMBERS}/:uid`]: async () => {
          await saving.done;
          return json(200, { ...VERA, role: "front_desk" });
        },
      },
    });
    const picker = await screen.findByRole<HTMLSelectElement>("combobox", {
      name: "Role of Vera Viewer",
    });

    await user.selectOptions(picker, "Front desk");

    expect(picker.disabled).toBe(true);
    expect(picker.value).toBe("front_desk"); // the new role shows while saving
    saving.open();
    await waitFor(() => expect(picker.disabled).toBe(false));

    const patches = callsWith(fetchMock, "PATCH", VERA_PATH);
    expect(patches).toHaveLength(1);
    expect(bodyOf(patches[0])).toEqual({ role: "front_desk" });
  });

  it("asks before removing: Cancel sends nothing, Confirm sends one DELETE", async () => {
    const { fetchMock } = renderAt("/p/1/members", { role: "owner" });
    const remove = await screen.findByRole("button", { name: "Remove Vera Viewer" });

    await user.click(remove);
    screen.getByRole("button", { name: "Confirm remove Vera Viewer" });
    expect(callsWith(fetchMock, "DELETE", VERA_PATH)).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Confirm remove Vera Viewer" })).toBeNull();
    expect(callsWith(fetchMock, "DELETE", VERA_PATH)).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Remove Vera Viewer" }));
    await user.click(screen.getByRole("button", { name: "Confirm remove Vera Viewer" }));

    // The confirmation closes once the request settles.
    await screen.findByRole("button", { name: "Remove Vera Viewer" });
    expect(callsWith(fetchMock, "DELETE", VERA_PATH)).toHaveLength(1);
  });

  describe("invite", () => {
    async function invite(email: string, role: string) {
      await user.type(await screen.findByLabelText("Email"), email);
      await user.selectOptions(screen.getByLabelText("Role"), role);
      await user.click(screen.getByRole("button", { name: "Create invite link" }));
    }

    it("shows the link, with the token after #, and a Copy button", async () => {
      const { fetchMock } = renderAt("/p/1/members", { role: "owner" });

      await invite("grace@example.com", "Front desk");

      await screen.findByDisplayValue(new RegExp(`/invite#${CREATED_TOKEN}$`));
      screen.getByRole("button", { name: "Copy" });
      const posts = callsWith(fetchMock, "POST", INVITATIONS);
      expect(posts).toHaveLength(1);
      expect(bodyOf(posts[0])).toEqual({ email: "grace@example.com", role: "front_desk" });
    });

    it("shows ALREADY_MEMBER under the email field", async () => {
      const message = "This user is already a member of the property";
      renderAt("/p/1/members", {
        role: "owner",
        routes: { [`POST ${INVITATIONS}`]: () => apiError(409, "ALREADY_MEMBER", message) },
      });

      await invite("vera@example.com", "Viewer");

      await waitFor(() => expect(errorOf("Email")).toBe(message));
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("shows ROLE_NOT_ASSIGNABLE above the form", async () => {
      const message = "You can only manage roles below your own";
      renderAt("/p/1/members", {
        role: "owner",
        routes: { [`POST ${INVITATIONS}`]: () => apiError(403, "ROLE_NOT_ASSIGNABLE", message) },
      });

      await invite("grace@example.com", "Manager");

      expect((await screen.findByRole("alert")).textContent).toBe(message);
    });
  });
});
