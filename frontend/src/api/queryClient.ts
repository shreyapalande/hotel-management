import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "./client";

const MAX_RETRIES = 3;

/**
 * Retrying a 4xx (bad request, not logged in, not found) can't succeed, so fail
 * at once: a retried 401 would mean more refresh attempts and seconds of delay
 * before the login page. 5xx and network errors retry up to 3 times with growing
 * delays, which also rides out a Render cold start.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false;
  }
  return failureCount < MAX_RETRIES;
}

/** A factory, so each test can have its own empty cache with the app's rules. */
export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry },
    },
  });
}
