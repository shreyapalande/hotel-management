import { z } from "zod";

/**
 * The New booking page's state, read from the URL, e.g.
 * ?check_in=2027-01-05&check_out=2027-01-08&num_guests=2&has_breakfast=true&cabin_id=3&guest_id=9
 * Every field has a .catch(), so a hand-edited or old link falls back to the
 * defaults instead of throwing. Whether the dates make sense together is
 * currentStep's job; the backend checks everything again.
 */
export const bookingDraftSchema = z.object({
  // Kept as "YYYY-MM-DD" strings: never turned into a Date (see components/dates).
  check_in: z.iso.date().optional().catch(undefined),
  check_out: z.iso.date().optional().catch(undefined),
  num_guests: z.coerce.number().int().min(1).catch(1),
  // Not z.coerce.boolean(): it turns the text "false" into true.
  has_breakfast: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .catch(false),
  cabin_id: z.coerce.number().int().positive().optional().catch(undefined),
  guest_id: z.coerce.number().int().positive().optional().catch(undefined),
});

/**
 * The Bookings page's URL state, for useListParams. date_from/date_to match
 * every stay that touches the period (the backend's rule). Whether To comes
 * before From is the page's check, so it can say so next to the field.
 */
export const bookingListSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
  sort: z.enum(["check_in", "-check_in", "total", "-total"]).catch("-check_in"),
  status: z
    .enum(["unconfirmed", "checked_in", "checked_out", "cancelled"])
    .optional()
    .catch(undefined),
  date_from: z.iso.date().optional().catch(undefined),
  date_to: z.iso.date().optional().catch(undefined),
  // Set by the Cabins page's "See its bookings" link; shown as a chip.
  cabin_id: z.coerce.number().int().positive().optional().catch(undefined),
});

export type BookingListParams = z.infer<typeof bookingListSchema>;

/** A guest's bookings on their page: only the page number is in the URL. */
export const guestBookingsSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
});
