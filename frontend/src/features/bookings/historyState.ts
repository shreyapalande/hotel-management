import { z } from "zod";

import { bookingDraftSchema } from "./schemas";

/** The dates step's values, saved in a history entry so Back can refill the form. */
export const prefillSchema = bookingDraftSchema.pick({
  check_in: true,
  check_out: true,
  num_guests: true,
  has_breakfast: true,
});

export type DatesPrefill = z.infer<typeof prefillSchema>;

/**
 * What the New booking page keeps in history state (never in the URL):
 * - notice: why you were sent back a step ("Birch was just booked…")
 * - gone: it no longer exists (only the demo deletes: DemoGone explains it)
 * - prefill: the dates form's values, for Back to the dates step
 * history.state can hold anything (another page's state, or nothing), so it is
 * parsed like the URL: anything unexpected becomes "nothing".
 */
const historyStateSchema = z
  .object({
    notice: z.string().optional().catch(undefined),
    gone: z.enum(["cabin", "guest"]).optional().catch(undefined),
    prefill: prefillSchema.optional().catch(undefined),
  })
  .catch({});

export type BookingHistoryState = z.infer<typeof historyStateSchema>;

export function readHistoryState(state: unknown): BookingHistoryState {
  return historyStateSchema.parse(state ?? {});
}
