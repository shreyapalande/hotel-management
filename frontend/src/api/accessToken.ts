/**
 * The access token, kept in memory only: never in localStorage, where any
 * script on the page could read it. A reload loses it, and apiFetch gets a new
 * one with the httpOnly refresh cookie.
 *
 * A plain module, not React state: apiFetch runs outside components. React
 * code can follow it with useSyncExternalStore(subscribeToAccessToken, getAccessToken).
 */

type Listener = () => void;

let accessToken: string | null = null;
const listeners = new Set<Listener>();

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  if (token === accessToken) {
    return;
  }
  accessToken = token;
  for (const listener of listeners) {
    listener();
  }
}

/** Calls `listener` whenever the token changes. Returns a function that unsubscribes. */
export function subscribeToAccessToken(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
