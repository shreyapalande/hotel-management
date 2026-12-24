import { getAccessToken, setAccessToken } from "./accessToken";

const REFRESH_PATH = "/api/v1/auth/refresh";

/** Error thrown by apiFetch for any non-2xx response. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** One message per invalid field of a 422 VALIDATION_ERROR, e.g. {password: "..."}. */
  readonly fields: Readonly<Record<string, string>>;

  constructor(
    status: number,
    code: string,
    message: string,
    fields: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** The backend's error body: {"error": {"code": "...", "message": "...", "fields"?: {...}}}. */
type ErrorBody = {
  error: { code: string; message: string; fields?: unknown };
};

function isErrorBody(value: unknown): value is ErrorBody {
  if (typeof value !== "object" || value === null || !("error" in value)) {
    return false;
  }
  const error = value.error;
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    "message" in error &&
    typeof error.message === "string"
  );
}

/** The string entries of `fields`; anything else is ignored. */
function readFields(fields: unknown): Record<string, string> {
  if (typeof fields !== "object" || fields === null) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(fields).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

async function toApiError(response: Response): Promise<ApiError> {
  // The body may not be our JSON (e.g. a proxy or host error page during a cold start).
  const body: unknown = await response.json().catch(() => null);
  if (isErrorBody(body)) {
    return new ApiError(
      response.status,
      body.error.code,
      body.error.message,
      readFields(body.error.fields),
    );
  }
  return new ApiError(
    response.status,
    `HTTP_${response.status}`,
    `Request failed with status ${response.status}`,
  );
}

/**
 * A 401 that a new access token can fix: the backend marks those (INVALID_TOKEN)
 * with `WWW-Authenticate: Bearer`. Login's and refresh's own 401s don't have it,
 * so a wrong password never triggers a refresh, and refresh can't loop.
 */
function needsNewAccessToken(response: Response): boolean {
  const challenge = response.headers.get("WWW-Authenticate");
  return response.status === 401 && challenge !== null && /^bearer\b/i.test(challenge);
}

// --- Refresh ---

let refreshInFlight: Promise<string | null> | null = null;

/**
 * Get a new access token with the refresh cookie.
 *
 * Concurrent callers share one request: the backend rotates the cookie on every
 * refresh, so two refreshes with the same cookie would look like a stolen token
 * being reused, and the backend would log the user out everywhere.
 *
 * Resolves to the new token, or to null when the session is over (refresh 401);
 * the stored token is then cleared. Network errors and 5xx reject instead and
 * keep the user logged in: a brief outage shouldn't log anyone out.
 */
export function refreshAccessToken(): Promise<string | null> {
  refreshInFlight ??= requestNewAccessToken().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function requestNewAccessToken(): Promise<string | null> {
  // fetch sends same-origin cookies by default, so the httpOnly refresh cookie goes along.
  const response = await fetch(REFRESH_PATH, {
    method: "POST",
    headers: { Accept: "application/json" },
  });
  if (response.status === 401) {
    setAccessToken(null);
    return null;
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body = (await response.json()) as { access_token: string };
  setAccessToken(body.access_token);
  return body.access_token;
}

// --- apiFetch ---

function send(
  path: string,
  init: RequestInit | undefined,
  token: string | null,
): Promise<Response> {
  // new Headers() accepts every form fetch allows (object, array, Headers);
  // spreading would silently drop the entries of a Headers instance.
  const headers = new Headers(init?.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (token !== null && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(path, { ...init, headers });
}

/**
 * RequestInit for a JSON body: `apiFetch(path, jsonRequest("POST", body))`.
 * The body is a string, so apiFetch can send it again after a refresh.
 */
export function jsonRequest(method: "POST" | "PATCH" | "PUT", body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

/**
 * "?a=1&b=false" from list parameters, or "" when there are none. Leaves out
 * undefined, null and "": the backend rejects unknown or invalid parameters
 * with 422, and an empty filter means "no filter". Keeps false as "false".
 */
export function toQueryString(
  params: Readonly<Record<string, string | number | boolean | null | undefined>>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      query.set(key, String(value));
    }
  }
  const text = query.toString();
  return text === "" ? "" : `?${text}`;
}

/**
 * Fetch a JSON endpoint of our own API, with the access token.
 *
 * Paths are relative (/api/...): in dev the Vite proxy forwards them to FastAPI,
 * in production the Vercel rewrite does, so the browser always sees one origin.
 *
 * On a 401 that a new token can fix, it refreshes once (shared with any other
 * request doing the same) and retries the request once. The retry sends `init`
 * again, so the body must be reusable: a string (our JSON), not a stream.
 *
 * T is what the caller expects back. It is not checked at runtime. A 204
 * response gives undefined.
 */
export async function apiFetch<T>(path: `/api/${string}`, init?: RequestInit): Promise<T> {
  const tokenSent = getAccessToken();
  let response = await send(path, init, tokenSent);

  if (needsNewAccessToken(response)) {
    // Another request may have refreshed while this one was in flight: then
    // use its token instead of refreshing again.
    const current = getAccessToken();
    const newToken =
      current !== null && current !== tokenSent ? current : await refreshAccessToken();
    if (newToken !== null) {
      response = await send(path, init, newToken); // once: a second 401 is thrown below
    }
  }

  if (!response.ok) {
    throw await toApiError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}
