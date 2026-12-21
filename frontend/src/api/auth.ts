import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { setAccessToken } from "./accessToken";
import { ApiError, apiFetch } from "./client";

/** GET /api/v1/users/me (UserResponse). */
export type User = {
  id: number;
  email: string;
  full_name: string;
  created_at: string;
};

export const meQueryKey = ["me"] as const;

/**
 * The logged-in user, or null when nobody is.
 *
 * On a page load there is no access token yet: /me answers 401, apiFetch
 * refreshes with the cookie and retries. Without a valid cookie the 401 is
 * thrown, and here it means "logged out": data, not an error. Only network
 * errors and 5xx stay errors.
 */
export async function fetchMe(): Promise<User | null> {
  try {
    return await apiFetch<User>("/api/v1/users/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}

export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: fetchMe,
    // Only our own login/logout change who is logged in, and they update this
    // query themselves. No refetch on window focus or remount.
    staleTime: Infinity,
  });
}

/** POST /api/v1/auth/login (LoginRequest). */
export type LoginInput = { email: string; password: string };

/** POST /api/v1/auth/register (RegisterRequest). */
export type RegisterInput = { email: string; password: string; full_name: string };

/** Login's and register's answer; they also set the refresh cookie. */
type TokenResponse = { access_token: string; token_type: "bearer" };

/**
 * Start a session with a token from login or register.
 *
 * Token first, then /me with it, then the user into "me". The last step also
 * replaces the null that a logout in this tab left there. Not invalidateQueries:
 * it refetches only while something watches "me", and fetchMe would turn a 401
 * into a silent "logged out". Here a failing /me is thrown, so the form shows it.
 */
async function startSession(queryClient: QueryClient, accessToken: string): Promise<void> {
  setAccessToken(accessToken);
  const user = await apiFetch<User>("/api/v1/users/me");
  // An older "me" fetch still running must not overwrite this answer.
  await queryClient.cancelQueries({ queryKey: meQueryKey });
  queryClient.setQueryData(meQueryKey, user);
}

function postJson<T>(path: `/api/${string}`, body: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: LoginInput) => {
      const tokens = await postJson<TokenResponse>("/api/v1/auth/login", input);
      await startSession(queryClient, tokens.access_token);
    },
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: RegisterInput) => {
      const tokens = await postJson<TokenResponse>("/api/v1/auth/register", input);
      await startSession(queryClient, tokens.access_token);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        // First: the backend revokes the refresh token and clears the cookie.
        await apiFetch<undefined>("/api/v1/auth/logout", { method: "POST" });
      } finally {
        // Only then forget the session locally, also when the request failed.
        // Done the other way round, something could ask for a refresh while
        // the cookie is still valid and log the user straight back in.
        setAccessToken(null);
        // Drop the previous user's cached data. "me" is set to null rather
        // than removed: an empty "me" would refetch (one /me and one /refresh
        // request, and a loading screen) only to learn nobody is logged in.
        queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== meQueryKey[0] });
        queryClient.setQueryData(meQueryKey, null);
      }
    },
  });
}
