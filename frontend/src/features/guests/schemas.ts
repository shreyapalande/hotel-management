import { z } from "zod";

// The guest list's URL state, for useListParams. Every field has a .catch(),
// so a hand-edited URL falls back to the defaults.
export const guestListSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
  sort: z.enum(["name", "-name", "created_at", "-created_at"]).catch("name"),
  // Over 100 characters the backend says 422: drop the search rather than
  // cut it, which would search for something the user didn't type.
  q: z.string().trim().max(100).optional().catch(undefined),
});

export type GuestListParams = z.infer<typeof guestListSchema>;

/** Optional text: blank is allowed (it means "none"), long text is not. */
const optionalText = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`);

/**
 * The create and edit form. Values stay strings; blank optional fields become
 * "left out" on create and null on edit (see GuestFormDialog). The lengths
 * match the guests columns. Quick feedback only; the backend checks again.
 */
export const guestFormSchema = z.object({
  full_name: z.string().trim().min(1, "Enter a name").max(200, "Use at most 200 characters"),
  email: optionalText(254).refine(
    (v) => v === "" || z.email().safeParse(v).success,
    "Enter a valid email, or leave it empty",
  ),
  phone: optionalText(50),
  nationality: optionalText(100),
  notes: optionalText(2000),
});

export type GuestFormValues = z.infer<typeof guestFormSchema>;
