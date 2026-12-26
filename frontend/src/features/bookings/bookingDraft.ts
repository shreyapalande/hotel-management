import type { z } from "zod";

import type { bookingDraftSchema } from "./schemas";

/** Inferred from the URL schema, so the parsed URL and this type can't drift apart. */
export type BookingDraft = z.infer<typeof bookingDraftSchema>;

export type BookingStep = "dates" | "cabin" | "guest" | "confirm";

/**
 * What decides whether a cabin is free and big enough. Not has_breakfast: it
 * only changes the price, which the next availability answer brings.
 */
export const STAY_FIELDS = ["check_in", "check_out", "num_guests"] as const;

type Stay = Pick<BookingDraft, (typeof STAY_FIELDS)[number]>;

/** True if both describe the same stay, so a cabin chosen for one fits the other. */
export function sameStay(a: Stay, b: Stay): boolean {
  return STAY_FIELDS.every((key) => a[key] === b[key]);
}

/**
 * Which step the New booking page shows, from the URL alone: the first thing
 * still missing. A guest chosen before the cabin is kept; the page just asks
 * for the cabin first.
 *
 * Doesn't know "today": a past check-in is caught by the availability
 * request (422 CHECKIN_IN_PAST), which the dates step shows.
 */
export function currentStep(draft: BookingDraft): BookingStep {
  const { check_in, check_out } = draft;
  // "YYYY-MM-DD" strings compare correctly as text.
  if (check_in === undefined || check_out === undefined || check_out <= check_in) {
    return "dates";
  }
  if (draft.cabin_id === undefined) {
    return "cabin";
  }
  if (draft.guest_id === undefined) {
    return "guest";
  }
  return "confirm";
}
