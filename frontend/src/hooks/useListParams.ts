import { useSearchParams } from "react-router";
import type { z } from "zod";

/**
 * List state (page, sort, filters) that lives only in the URL, so refresh,
 * Back and shared links all keep it. The schema decides the shape: give every
 * field a .catch(), so a bad URL falls back to defaults instead of throwing.
 *
 * Call setParams once per user action, with every change in it: two calls in
 * the same tick build on the same old URL, so the second overwrites the first.
 */
export function useListParams<T extends object>(schema: z.ZodType<T>) {
  const [searchParams, setSearchParams] = useSearchParams();
  const params = schema.parse(Object.fromEntries(searchParams));

  // state: history state for the new entry (the New booking page keeps a
  // notice and form values there).
  function setParams(changes: Partial<T>, options?: { replace?: boolean; state?: unknown }) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined || value === "") {
        next.delete(key); // a cleared filter leaves no trace in the URL
      } else {
        next.set(key, String(value));
      }
    }
    // A new filter or sort starts from page 1, so you never land past the end.
    if (!("page" in changes)) {
      next.delete("page");
    }
    setSearchParams(next, options);
  }

  return [params, setParams] as const;
}
