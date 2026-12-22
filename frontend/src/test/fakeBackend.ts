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

/** The `:name` segments of the matched pattern, e.g. { pid: "1" } for /properties/:pid. */
export type Params = Readonly<Record<string, string>>;

export type Route = (init: RequestInit, params: Params) => Response | Promise<Response>;

/** Splits a route key into its method (null: any method) and path. */
function parseKey(key: string): { method: string | null; path: string } {
  const space = key.indexOf(" ");
  return space === -1
    ? { method: null, path: key }
    : { method: key.slice(0, space).toUpperCase(), path: key.slice(space + 1) };
}

/** Params if `path` fits `pattern` segment by segment, else null. */
function matchPath(pattern: string, path: string): Params | null {
  const want = pattern.split("/");
  const got = path.split("/");
  if (want.length !== got.length) return null;
  const params: Record<string, string> = {};
  for (const [i, segment] of want.entries()) {
    if (segment.startsWith(":")) {
      params[segment.slice(1)] = got[i];
    } else if (segment !== got[i]) {
      return null;
    }
  }
  return params;
}

/**
 * The route for one request. Keys are "/path" (any method) or "METHOD /path";
 * a ":name" segment matches any one segment. Exact paths beat patterns, and
 * method-specific keys beat any-method keys.
 */
function findRoute(
  routes: Record<string, Route>,
  method: string,
  path: string,
): { route: Route; params: Params } | undefined {
  const candidates = Object.entries(routes)
    .map(([key, route]) => ({ ...parseKey(key), route }))
    .filter((c) => c.method === null || c.method === method);
  const rank = (c: { method: string | null; path: string }) =>
    (c.path.includes("/:") ? 2 : 0) + (c.method === null ? 1 : 0);
  candidates.sort((a, b) => rank(a) - rank(b));
  for (const c of candidates) {
    const params = matchPath(c.path, path);
    if (params !== null) return { route: c.route, params };
  }
  return undefined;
}

/**
 * Mocks fetch with one handler per route (see findRoute); returns the mock to
 * inspect calls. Undo it with vi.unstubAllGlobals() in afterEach.
 */
export function fakeBackend(routes: Record<string, Route>) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
    const method = (init.method ?? "GET").toUpperCase();
    const found = findRoute(routes, method, String(input));
    if (found === undefined) {
      throw new Error(`No fake route for ${method} ${String(input)}`);
    }
    return Promise.resolve(found.route(init, found.params));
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
