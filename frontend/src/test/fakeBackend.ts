import { vi } from "vitest";

// --- A fake backend behind a mocked fetch ---

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/** The backend's 401 for a missing, bad or expired access token. */
export function invalidToken(): Response {
  return json(
    401,
    { error: { code: "INVALID_TOKEN", message: "Invalid or expired token" } },
    { "WWW-Authenticate": "Bearer" },
  );
}

export function refreshed(token: string): Response {
  return json(200, { access_token: token, token_type: "bearer" });
}

/** Lets every pending promise callback run first (a macrotask runs after all microtasks). */
export function afterPendingCallbacks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export type Route = (init: RequestInit) => Response | Promise<Response>;

/**
 * Mocks fetch with one handler per path; returns the mock to inspect calls.
 * Undo it with vi.unstubAllGlobals() in afterEach.
 */
export function fakeBackend(routes: Record<string, Route>) {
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

export function callsTo(fetchMock: ReturnType<typeof fakeBackend>, path: string): RequestInit[] {
  return fetchMock.mock.calls
    .filter(([input]) => String(input) === path)
    .map(([, init]) => init ?? {});
}

export function authorization(init: RequestInit): string | null {
  return new Headers(init.headers).get("Authorization");
}
