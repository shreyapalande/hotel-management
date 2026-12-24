import { z } from "zod";

// The cabin list's URL state, for useListParams. Every field has a .catch(),
// so a hand-edited URL like ?page=abc&sort=hack falls back to the defaults.
export const cabinListSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
  sort: z.enum(["name", "-name", "price", "-price", "capacity", "-capacity"]).catch("name"),
  status: z.enum(["active", "archived", "all"]).catch("active"),
  // Not z.coerce.boolean(): it turns the text "false" into true.
  has_discount: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional()
    .catch(undefined),
});

export type CabinListParams = z.infer<typeof cabinListSchema>;
