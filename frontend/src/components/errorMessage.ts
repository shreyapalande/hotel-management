import { ApiError } from "../api/client";

/**
 * A message that is safe to show to the user for any thrown error.
 * 4xx messages come from our backend and are written for users. 5xx bodies
 * may be a host's error page, and other errors (a TypeError from fetch when
 * offline) have technical messages, so those get a general text instead.
 */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status < 500) {
      return error.message;
    }
    return "The server had a problem. Please try again.";
  }
  return "Can't reach the server. Check your connection and try again.";
}
