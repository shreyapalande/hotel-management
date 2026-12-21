import type { Location } from "react-router";

/** What RequireAuth puts in the location state when it sends someone to /login. */
export type RedirectState = { from: string };

export function redirectStateFor(location: Location): RedirectState {
  return { from: `${location.pathname}${location.search}${location.hash}` };
}

/**
 * Where to go after logging in. location.state is typed `any` and comes from
 * history, so check it: only a path on this site ("/x", not "//other.site").
 */
export function redirectTarget(state: unknown): string {
  if (typeof state === "object" && state !== null && "from" in state) {
    const from = state.from;
    if (typeof from === "string" && from.startsWith("/") && !from.startsWith("//")) {
      return from;
    }
  }
  return "/";
}
