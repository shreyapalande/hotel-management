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
