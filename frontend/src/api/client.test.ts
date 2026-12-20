import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAccessToken, setAccessToken, subscribeToAccessToken } from "./accessToken";
import { ApiError, apiFetch } from "./client";

const ME = "/api/v1/users/me";
const REFRESH = "/api/v1/auth/refresh";

// --- A fake backend behind a mocked fetch ---

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/** The backend's 401 for a missing, bad or expired access token. */
function invalidToken(): Response {
  return json(
    401,
    { error: { code: "INVALID_TOKEN", message: "Invalid or expired token" } },
    { "WWW-Authenticate": "Bearer" },
  );
}

function refreshed(token: string): Response {
  return json(200, { access_token: token, token_type: "bearer" });
}

/** Lets every pending promise callback run first (a macrotask runs after all microtasks). */
function afterPendingCallbacks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

type Route = (init: RequestInit) => Response | Promise<Response>;

/** Mocks fetch with one handler per path; returns the mock to inspect calls. */
function fakeBackend(routes: Record<string, Route>) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
    const route = routes[String(input)];
    if (route === undefined) {
      throw new Error(`No fake route for ${String(input)}`);
    }
    return Promise.resolve(route(init));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function callsTo(fetchMock: ReturnType<typeof fakeBackend>, path: string): RequestInit[] {
  return fetchMock.mock.calls
    .filter(([input]) => String(input) === path)
    .map(([, init]) => init ?? {});
}

function authorization(init: RequestInit): string | null {
  return new Headers(init.headers).get("Authorization");
}

/** /me accepts only `Bearer <token>`. */
function meRequiring(token: string): Route {
  return (init) =>
    authorization(init) === `Bearer ${token}` ? json(200, { id: 1 }) : invalidToken();
}

beforeEach(() => {
  setAccessToken(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// --- Tests ---

describe("Authorization header", () => {
  it("sends the stored access token", async () => {
    setAccessToken("old");
    const fetchMock = fakeBackend({ [ME]: meRequiring("old") });

    await expect(apiFetch(ME)).resolves.toEqual({ id: 1 });

    expect(authorization(callsTo(fetchMock, ME)[0])).toBe("Bearer old");
  });

  it("sends no header without a token", async () => {
    const fetchMock = fakeBackend({ [ME]: () => json(200, { id: 1 }) });

    await apiFetch(ME);

    expect(authorization(callsTo(fetchMock, ME)[0])).toBeNull();
  });
});

describe("refresh on 401", () => {
  it("refreshes and retries once with the new token", async () => {
    setAccessToken("old");
    const fetchMock = fakeBackend({
      [ME]: meRequiring("new"),
      [REFRESH]: () => refreshed("new"),
    });

    await expect(apiFetch(ME)).resolves.toEqual({ id: 1 });

    expect(callsTo(fetchMock, REFRESH)).toHaveLength(1);
    expect(callsTo(fetchMock, ME).map(authorization)).toEqual(["Bearer old", "Bearer new"]);
    expect(getAccessToken()).toBe("new");
  });

  it("shares one refresh between requests that fail at the same time", async () => {
    setAccessToken("old");
    const fetchMock = fakeBackend({
      [ME]: meRequiring("new"),
      // Answer only after all three requests have had their 401 and asked for a refresh.
      [REFRESH]: async () => {
        await afterPendingCallbacks();
        return refreshed("new");
      },
    });

    const results = await Promise.all([apiFetch(ME), apiFetch(ME), apiFetch(ME)]);

    expect(results).toEqual([{ id: 1 }, { id: 1 }, { id: 1 }]);
    expect(callsTo(fetchMock, REFRESH)).toHaveLength(1);
    expect(callsTo(fetchMock, ME).map(authorization)).toEqual([
      "Bearer old",
      "Bearer old",
      "Bearer old",
      "Bearer new",
      "Bearer new",
      "Bearer new",
    ]);
  });

  it("reuses a token another request got meanwhile, without refreshing", async () => {
    setAccessToken("old");
    const fetchMock = fakeBackend({
      [ME]: (init) => {
        if (authorization(init) === "Bearer new") {
          return json(200, { id: 1 });
        }
        setAccessToken("new"); // another request refreshed while this one was in flight
        return invalidToken();
      },
      [REFRESH]: () => refreshed("unexpected"),
    });

    await expect(apiFetch(ME)).resolves.toEqual({ id: 1 });

    expect(callsTo(fetchMock, REFRESH)).toHaveLength(0);
  });

  it("retries only once: a second 401 is thrown", async () => {
    setAccessToken("old");
    const fetchMock = fakeBackend({
      [ME]: () => invalidToken(),
      [REFRESH]: () => refreshed("new"),
    });

    await expect(apiFetch(ME)).rejects.toMatchObject({ status: 401, code: "INVALID_TOKEN" });

    expect(callsTo(fetchMock, REFRESH)).toHaveLength(1);
    expect(callsTo(fetchMock, ME)).toHaveLength(2);
  });

  it("logs out when the refresh itself is rejected", async () => {
    setAccessToken("old");
    const fetchMock = fakeBackend({
      [ME]: meRequiring("new"),
      [REFRESH]: () =>
        json(401, { error: { code: "INVALID_REFRESH_TOKEN", message: "Session ended" } }),
    });
    const listener = vi.fn();
    const unsubscribe = subscribeToAccessToken(listener);

    // The original 401 is thrown, not the refresh's.
    await expect(apiFetch(ME)).rejects.toMatchObject({ status: 401, code: "INVALID_TOKEN" });
    unsubscribe();

    expect(getAccessToken()).toBeNull();
    expect(listener).toHaveBeenCalledOnce();
    expect(callsTo(fetchMock, ME)).toHaveLength(1); // no retry
  });

  it("stays logged in when the refresh fails with a server error", async () => {
    setAccessToken("old");
    fakeBackend({
      [ME]: meRequiring("new"),
      [REFRESH]: () => new Response("Bad gateway", { status: 502 }),
    });

    await expect(apiFetch(ME)).rejects.toMatchObject({ status: 502, code: "HTTP_502" });

    expect(getAccessToken()).toBe("old");
  });

  it("does not refresh on a 401 without a Bearer challenge (wrong password)", async () => {
    const login = "/api/v1/auth/login";
    const fetchMock = fakeBackend({
      [login]: () =>
        json(401, {
          error: { code: "INVALID_CREDENTIALS", message: "Incorrect email or password" },
        }),
    });

    await expect(apiFetch(login, { method: "POST", body: "{}" })).rejects.toMatchObject({
      status: 401,
      code: "INVALID_CREDENTIALS",
    });

    expect(callsTo(fetchMock, REFRESH)).toHaveLength(0);
  });
});

describe("responses", () => {
  it("returns undefined for 204 No Content", async () => {
    const logout = "/api/v1/auth/logout";
    fakeBackend({ [logout]: () => new Response(null, { status: 204 }) });

    await expect(apiFetch(logout, { method: "POST" })).resolves.toBeUndefined();
  });

  it("puts a 422's field messages on the error", async () => {
    const register = "/api/v1/auth/register";
    fakeBackend({
      [register]: () =>
        json(422, {
          error: {
            code: "VALIDATION_ERROR",
            message: "Some fields are invalid",
            fields: { password: "String should have at least 8 characters" },
          },
        }),
    });

    const error: unknown = await apiFetch(register, { method: "POST", body: "{}" }).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      code: "VALIDATION_ERROR",
      fields: { password: "String should have at least 8 characters" },
    });
  });
});
