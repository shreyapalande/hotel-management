import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { setAccessToken } from "./accessToken";
import { ApiError, apiFetch, jsonRequest } from "./client";
import { propertyKeys } from "./properties";
import type {
  DemoLoginInput,
  DemoStatus,
  LoginInput,
  PropertyListItem,
  RegisterInput,
  Role,
  TokenResponse,
  User,
} from "./types";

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

/**
 * Start a session with a token from login or register.
 *
 * Token first, then /me with it, then the user into "me". The last step also
 * replaces the null that a logout in this tab left there. Not invalidateQueries:
 * it refetches only while something watches "me", and fetchMe would turn a 401
 * into a silent "logged out". Here a failing /me is thrown, so the form shows it.
 *
 * `alsoLoad` runs with the new token, and before the user counts as logged in.
 */
async function startSession(
  queryClient: QueryClient,
  accessToken: string,
  alsoLoad?: () => Promise<void>,
): Promise<void> {
  setAccessToken(accessToken);
  const [user] = await Promise.all([apiFetch<User>("/api/v1/users/me"), alsoLoad?.()]);
  // An older "me" fetch still running must not overwrite this answer.
  await queryClient.cancelQueries({ queryKey: meQueryKey });
  queryClient.setQueryData(meQueryKey, user);
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: LoginInput) => {
      // Login's and register's answer; they also set the refresh cookie.
      const tokens = await apiFetch<TokenResponse>(
        "/api/v1/auth/login",
        jsonRequest("POST", input),
      );
      await startSession(queryClient, tokens.access_token);
    },
  });
}

/** Whether the login page offers the demo. */
export function useDemoStatus() {
  return useQuery({
    queryKey: ["demo"],
    queryFn: () => apiFetch<DemoStatus>("/api/v1/auth/demo"),
    staleTime: Infinity,
  });
}

/**
 * Log in to the demo hotel. Slow when the hotel has to be rebuilt first.
 * onHotel gets the hotel's id before the user counts as logged in, because
 * from that moment on GuestOnly sends them on.
 */
export function useDemoLogin(onHotel: (propertyId: number) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (role: Role) => {
      const input: DemoLoginInput = { role };
      const tokens = await apiFetch<TokenResponse>("/api/v1/auth/demo", jsonRequest("POST", input));
      await startSession(queryClient, tokens.access_token, async () => {
        const hotels = await apiFetch<PropertyListItem[]>("/api/v1/properties");
        queryClient.setQueryData(propertyKeys.list(), hotels);
        // A demo user belongs to one hotel: nobody can invite them to another.
        if (hotels.length > 0) {
          onHotel(hotels[0].id);
        }
      });
    },
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: RegisterInput) => {
      const tokens = await apiFetch<TokenResponse>(
        "/api/v1/auth/register",
        jsonRequest("POST", input),
      );
      await startSession(queryClient, tokens.access_token);
    },
  });
}

/**
 * Forget everything cached for the user whose session just ended (logout, or
 * a refresh that failed mid-session), so the next person to log in on this
 * browser never sees it, not even for a frame.
 *
 * "me" is set to null rather than removed: an empty "me" would refetch (one
 * /me and one /refresh request, and a loading screen) only to learn nobody is
 * logged in.
 */
export function endSession(queryClient: QueryClient): void {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== meQueryKey[0] });
  queryClient.setQueryData(meQueryKey, null);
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
        endSession(queryClient);
      }
    },
  });
}
