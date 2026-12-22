import { createContext, useContext } from "react";

import type { User } from "../../api/types";

export type AuthState =
  /** First check (or a retry) still running. */
  | { status: "loading" }
  /** The check failed with a network error or 5xx: unknown, not logged out. */
  | { status: "error"; error: unknown; retry: () => void }
  | { status: "anonymous" }
  | { status: "authenticated"; user: User };

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const auth = useContext(AuthContext);
  if (auth === null) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return auth;
}

/** The logged-in user, for pages behind <RequireAuth>. */
export function useCurrentUser(): User {
  const auth = useAuth();
  if (auth.status !== "authenticated") {
    throw new Error("useCurrentUser must be used behind <RequireAuth>");
  }
  return auth.user;
}
