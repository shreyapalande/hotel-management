/** Error thrown by apiFetch for any non-2xx response. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/** The backend's error body: {"error": {"code": "...", "message": "..."}}. */
type ErrorBody = {
  error: { code: string; message: string };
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

/**
 * Fetch a JSON endpoint of our own API.
 *
 * Paths are relative (/api/...): in dev the Vite proxy forwards them to FastAPI,
 * in production the Vercel rewrite does, so the browser always sees one origin.
 *
 * T is what the caller expects back. It is not checked at runtime.
 */
export async function apiFetch<T>(path: `/api/${string}`, init?: RequestInit): Promise<T> {
  // new Headers() accepts every form fetch allows (object, array, Headers);
  // spreading would silently drop the entries of a Headers instance.
  const headers = new Headers(init?.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  const response = await fetch(path, { ...init, headers });

  if (!response.ok) {
    // The body may not be our JSON (e.g. a proxy or host error page during a cold start).
    const body: unknown = await response.json().catch(() => null);
    if (isErrorBody(body)) {
      throw new ApiError(response.status, body.error.code, body.error.message);
    }
    throw new ApiError(
      response.status,
      `HTTP_${response.status}`,
      `Request failed with status ${response.status}`,
    );
  }

  return (await response.json()) as T;
}
