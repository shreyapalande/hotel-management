// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ADA, ADA_PASSWORD } from "../../test/authBackend";
import { callsTo, json } from "../../test/fakeBackend";
import {
  ACCEPT,
  ADA_PREVIEW,
  apiError,
  bodyOf,
  PREVIEW,
  renderAt,
} from "../../test/propertyBackend";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

afterEach(() => vi.unstubAllGlobals());

const JOIN = "Join Lakeside Lodge as Viewer";

describe("Accept invite page", () => {
  it("previews the invitation", async () => {
    const { fetchMock } = renderAt("/invite#abc");

    await screen.findByRole("heading", { name: JOIN });
    screen.getByRole("button", { name: "Accept" });
    expect(bodyOf(callsTo(fetchMock, PREVIEW)[0])).toEqual({ token: "abc" });
  });

  it("warns about an email mismatch and offers no Accept", async () => {
    renderAt("/invite#abc", {
      routes: {
        [`POST ${PREVIEW}`]: () => json(200, { ...ADA_PREVIEW, email: "other@example.com" }),
      },
    });

    await screen.findByRole("heading", { name: "This invitation isn't for you" });
    screen.getByText("other@example.com");
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it.each([
    [404, "INVITATION_NOT_FOUND", "This link isn't valid, or the invitation was withdrawn."],
    [409, "INVITATION_USED", "This invitation was already used."],
    [410, "INVITATION_EXPIRED", "This invitation has expired. Ask for a new one."],
  ])("shows its message for a %i %s", async (status, code, message) => {
    renderAt("/invite#abc", {
      routes: { [`POST ${PREVIEW}`]: () => apiError(status, code, "from the backend") },
    });

    await screen.findByText(message);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("accepts with one request, never previews again, and lands on the property", async () => {
    const { fetchMock } = renderAt("/invite#abc", { role: "viewer" });
    await user.click(await screen.findByRole("button", { name: "Accept" }));

    await screen.findByRole("heading", { level: 1, name: "Lakeside Lodge" });
    screen.getByRole("link", { name: "Today" });
    expect(callsTo(fetchMock, ACCEPT)).toHaveLength(1);
    expect(bodyOf(callsTo(fetchMock, ACCEPT)[0])).toEqual({ token: "abc" });
    // No refetch of the used invite: it would answer 409 "already used".
    expect(callsTo(fetchMock, PREVIEW)).toHaveLength(1);
  });
});

describe("Logged out at /invite#abc", () => {
  it("comes back to the invite after logging in", async () => {
    const { fetchMock } = renderAt("/invite#abc", { loggedIn: false });
    await screen.findByRole("heading", { name: "Log in" });

    await user.type(screen.getByLabelText("Email"), ADA.email);
    await user.type(screen.getByLabelText("Password"), ADA_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await screen.findByRole("heading", { name: JOIN });
    // The hash survived the detour: the token came from it.
    expect(bodyOf(callsTo(fetchMock, PREVIEW)[0])).toEqual({ token: "abc" });
  });

  it("comes back to the invite after registering through Create one", async () => {
    const { fetchMock } = renderAt("/invite#abc", {
      loggedIn: false,
      routes: {
        [`POST ${PREVIEW}`]: () => json(200, { ...ADA_PREVIEW, email: "grace@example.com" }),
      },
    });
    await user.click(await screen.findByRole("link", { name: "Create one" }));
    await screen.findByRole("heading", { name: "Create an account" });

    await user.type(screen.getByLabelText("Name"), "Grace Hopper");
    await user.type(screen.getByLabelText("Email"), "grace@example.com");
    await user.type(screen.getByLabelText("Password"), ADA_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await screen.findByRole("heading", { name: JOIN });
    expect(bodyOf(callsTo(fetchMock, PREVIEW)[0])).toEqual({ token: "abc" });
  });
});
