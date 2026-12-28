// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { propertyKeys } from "../../api/properties";
import type { Role } from "../../api/types";
import { callsTo, json, type Route } from "../../test/fakeBackend";
import { errorOf } from "../../test/form";
import {
  apiError,
  bodyOf,
  LODGE,
  LODGE_PATH,
  LODGE_SETTINGS,
  renderAt,
} from "../../test/propertyBackend";

const SETTINGS = "/p/1/settings";
const BREAKFAST = "Breakfast price per guest per night";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => vi.unstubAllGlobals());

/** Opens the page and waits for the form. */
async function openSettings(routes: Record<string, Route> = {}, role: Role = "manager") {
  const result = renderAt(SETTINGS, { role, routes });
  await screen.findByLabelText("Name");
  return result;
}

async function retype(label: string, value: string) {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  await user.type(input, value);
}

const save = () => user.click(screen.getByRole("button", { name: "Save" }));
const valueOf = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;

/** The body of every PATCH the page sent. */
function patches(fetchMock: ReturnType<typeof renderAt>["fetchMock"]) {
  return callsTo(fetchMock, LODGE_PATH)
    .filter((init) => init.method === "PATCH")
    .map(bodyOf);
}

describe("Settings", () => {
  it("sends only the field that changed, and says Saved", async () => {
    const { fetchMock } = await openSettings();
    expect(valueOf("Check-in from")).toBe("15:00"); // the API's 15:00:00

    await retype("Check-out by", "10:30");
    await save();

    await screen.findByText("Saved");
    expect(patches(fetchMock)).toEqual([{ check_out_time: "10:30" }]);
  });

  it("sends the right types for numbers and money", async () => {
    const { fetchMock } = await openSettings();

    await retype("Minimum nights", "2");
    await retype(BREAKFAST, "12.50");
    await save();

    await screen.findByText("Saved");
    expect(patches(fetchMock)).toEqual([{ min_nights: 2, breakfast_price: "12.50" }]);
  });

  it("sends nothing when the values are the same, however they are written", async () => {
    const { fetchMock } = await openSettings();

    await retype("Check-in from", "15:00");
    await retype(BREAKFAST, "15"); // loaded as 15.00
    await retype("Name", ` ${LODGE.name} `);
    await save();

    await screen.findByText("Nothing to save");
    expect(patches(fetchMock)).toEqual([]);
  });

  it("measures the second save against the first", async () => {
    const { fetchMock } = await openSettings();

    await retype("Maximum nights", "14");
    await save();
    await screen.findByText("Saved");
    await retype("Maximum nights", "30");
    await save();

    await waitFor(() =>
      expect(patches(fetchMock)).toEqual([{ max_nights: 14 }, { max_nights: 30 }]),
    );
  });

  it("shows a new name in the page title", async () => {
    await openSettings();

    await retype("Name", "Hillside Lodge");
    await save();

    await screen.findByRole("heading", { level: 1, name: "Hillside Lodge" });
  });

  it("refuses check-out later than check-in without asking the server", async () => {
    const { fetchMock } = await openSettings();

    await retype("Check-out by", "16:00");
    await save();

    await waitFor(() =>
      expect(errorOf("Check-out by")).toBe("Check-out can't be later than check-in"),
    );
    expect(patches(fetchMock)).toEqual([]);
  });

  it("puts the server's error under its field and keeps what was typed", async () => {
    // Another Manager moved check-in to 09:00 after this page loaded.
    const message = "Check-out can't be later than check-in";
    await openSettings({
      [`PATCH ${LODGE_PATH}`]: () => apiError(422, "INVALID_CHECK_TIMES", message),
    });

    await retype("Check-out by", "10:30");
    await save();

    await waitFor(() => expect(errorOf("Check-out by")).toBe(message));
    expect(valueOf("Check-out by")).toBe("10:30");
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("a background refetch doesn't overwrite typing, or send another Manager's field", async () => {
    let current = LODGE_SETTINGS;
    const { fetchMock, queryClient } = await openSettings({
      [`GET ${LODGE_PATH}`]: () => json(200, current),
    });

    await retype("Name", "Hillside Lodge");
    current = { ...LODGE_SETTINGS, max_nights: 7 };
    await queryClient.refetchQueries({ queryKey: propertyKeys.detail(LODGE.id), exact: true });
    expect(valueOf("Name")).toBe("Hillside Lodge");
    await save();

    await waitFor(() => expect(patches(fetchMock)).toEqual([{ name: "Hillside Lodge" }]));
  });
});

describe("Settings access", () => {
  it.each<[Role, boolean]>([
    ["owner", true],
    ["manager", true],
    ["front_desk", false],
    ["viewer", false],
  ])("%s can open Settings: %s", async (role, allowed) => {
    const { fetchMock } = renderAt(SETTINGS, { role });

    if (allowed) {
      await screen.findByLabelText("Name");
    } else {
      await screen.findByRole("heading", { name: "Forbidden" });
      expect(screen.queryByLabelText("Name")).toBeNull();
      expect(callsTo(fetchMock, LODGE_PATH)).toEqual([]);
    }
    expect(screen.queryByRole("link", { name: "Settings" }) !== null).toBe(allowed);
  });
});
