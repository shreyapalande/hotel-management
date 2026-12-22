import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";

import { getAccessToken, subscribeToAccessToken } from "../../api/accessToken";
import { endSession, useMe } from "../../api/auth";
import { AuthContext, type AuthState } from "./authContext";

/**
 * Who is logged in, for the whole app.
 *
 * No startup effect: useMe's first fetch is the startup check (apiFetch
 * refreshes with the cookie on the way). The token store is followed too,
 * because apiFetch clears it when a refresh fails mid-session; that logs the
 * user out even though "me" still holds their data.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const token = useSyncExternalStore(subscribeToAccessToken, getAccessToken);
  const me = useMe();
  const queryClient = useQueryClient();

  // When a session ends without logout (apiFetch's refresh failed and cleared
  // the token), drop the cached data too, as logout does. A subscription,
  // not a fetch: it only reacts to the token store.
  useEffect(() => {
    let previous = getAccessToken();
    return subscribeToAccessToken(() => {
      const current = getAccessToken();
      if (previous !== null && current === null) {
        endSession(queryClient);
      }
      previous = current;
    });
  }, [queryClient]);

  let state: AuthState;
  if (me.isPending || (me.data === undefined && me.isFetching)) {
    // isFetching: after Retry, show the loading screen again, not the old error.
    state = { status: "loading" };
  } else if (me.data === undefined) {
    // Failed with no answer at all (network error or 5xx, after the retries).
    state = { status: "error", error: me.error, retry: () => void me.refetch() };
  } else if (me.data !== null && token !== null) {
    state = { status: "authenticated", user: me.data };
  } else {
    state = { status: "anonymous" };
  }

  return <AuthContext value={state}>{children}</AuthContext>;
}
