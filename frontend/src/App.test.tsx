// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAccessToken, setAccessToken } from "./api/accessToken";
import { meQueryKey } from "./api/auth";
import { propertyKeys } from "./api/properties";
import { authBackend, ME, newSession, REFRESH } from "./test/authBackend";
import { afterPendingCallbacks, callsTo } from "./test/fakeBackend";
import { renderApp } from "./test/renderApp";

/** Home is the properties page ("/" redirects there). */
function findHome() {
  return screen.findByRole("heading", { name: "Your properties" });
}

function findLogin() {
  return screen.findByRole("heading", { name: "Log in" });
}

beforeEach(() => {
  setAccessToken(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("page load", () => {
  it("says what the app is while the session check runs", () => {
    authBackend(newSession({ cookieValid: true }));
    renderApp();

    screen.getByRole("heading", { name: "Hotel management system" });
    screen.getByText(/^A staff dashboard for cabin hotels/);
    expect(screen.getByRole("status").textContent).toContain("Checking your session…");
  });

  it("restores the session from a valid refresh cookie", async () => {
    const fetchMock = authBackend(newSession({ cookieValid: true }));
    renderApp();

    await findHome();
    expect(callsTo(fetchMock, REFRESH)).toHaveLength(1);
    expect(callsTo(fetchMock, ME)).toHaveLength(2); // 401 without a token, then the retry
  });

  it("ends on the login page without a refresh cookie, not on an error", async () => {
    const fetchMock = authBackend(newSession({ cookieValid: false }));
    renderApp();

    await findLogin();
    expect(screen.queryByRole("alert")).toBeNull();
    // The 401 is an answer, not a failure: no query retries, one refresh only.
    expect(callsTo(fetchMock, ME)).toHaveLength(1);
    expect(callsTo(fetchMock, REFRESH)).toHaveLength(1);
  });

  it("shows an error with Retry when the backend is down, not the login page", async () => {
    const session = newSession({ cookieValid: true, down: true });
    const fetchMock = authBackend(session);
    renderApp();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The server had a problem. Please try again.");
    expect(screen.queryByRole("heading", { name: "Log in" })).toBeNull();
    expect(callsTo(fetchMock, ME)).toHaveLength(4); // the first try and 3 retries

    session.down = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));

    await findHome();
  });
});

describe("routing", () => {
  it("sends a logged-in user away from /login to home", async () => {
    authBackend(newSession({ cookieValid: true }));
    renderApp("/login");

    await findHome();
  });

  it("sends a logged-in user back to the page they were sent away from", async () => {
    authBackend(newSession({ cookieValid: true }));
    renderApp({ pathname: "/login", state: { from: "/no-such-page" } });

    await screen.findByRole("heading", { name: "Page not found" });
  });

  it("shows the not-found page for an unknown path", async () => {
    authBackend(newSession());
    renderApp("/no-such-page");

    await screen.findByRole("heading", { name: "Page not found" });
  });

  it("goes to /login when the session ends mid-way (a refresh was rejected)", async () => {
    authBackend(newSession({ cookieValid: true }));
    renderApp();
    await findHome();

    // What apiFetch does when a refresh answers 401.
    act(() => setAccessToken(null));

    await findLogin();
  });

  it("clears the cached data when the session ends mid-way, like logout", async () => {
    authBackend(newSession({ cookieValid: true }));
    const queryClient = renderApp();
    await findHome();
    queryClient.setQueryData(propertyKeys.list(), [{ id: 1, name: "Ada's lodge", role: "owner" }]);

    act(() => setAccessToken(null));

    await findLogin();
    // The next person to log in on this browser must not see Ada's properties.
    expect(queryClient.getQueryData(propertyKeys.list())).toBeUndefined();
    expect(queryClient.getQueryData(meQueryKey)).toBeNull();
  });
});

describe("logout", () => {
  it("waits for the backend before forgetting the session, then clears the cache", async () => {
    let finishLogout!: () => void;
    const session = newSession({
      cookieValid: true,
      logoutDone: new Promise((resolve) => {
        finishLogout = resolve;
      }),
    });
    const fetchMock = authBackend(session);
    const queryClient = renderApp();
    await findHome();
    queryClient.setQueryData(["cabins"], ["Ada's cabin"]);

    await userEvent.setup().click(screen.getByRole("button", { name: "Log out" }));

    // The logout request is in flight and the cookie still valid. Nothing may
    // ask for a new token now: it would succeed and log the user back in.
    screen.getByRole("button", { name: "Logging out…" });
    await act(afterPendingCallbacks);
    expect(callsTo(fetchMock, REFRESH)).toHaveLength(1); // only the page load's

    act(() => finishLogout());

    await findLogin();
    await act(afterPendingCallbacks);
    expect(callsTo(fetchMock, REFRESH)).toHaveLength(1);
    expect(callsTo(fetchMock, ME)).toHaveLength(2); // no refetch of "me" either
    expect(getAccessToken()).toBeNull();
    expect(queryClient.getQueryData(meQueryKey)).toBeNull();
    expect(queryClient.getQueryData(["cabins"])).toBeUndefined();
  });

  it("logs out locally even when the logout request fails", async () => {
    authBackend(newSession({ cookieValid: true, logoutStatus: 502 }));
    renderApp();
    await findHome();

    await userEvent.setup().click(screen.getByRole("button", { name: "Log out" }));

    await findLogin();
    expect(getAccessToken()).toBeNull();
  });
});
