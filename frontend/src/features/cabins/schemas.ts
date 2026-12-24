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

// Matches the backend's NUMERIC(10, 2): up to 8 digits, then up to 2 decimals.
const money = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter an amount like 120 or 120.50");

/**
 * The create and edit form. Every value stays the text the user typed: money
 * is sent as that string, never via a JS number. Quick feedback only; the
 * backend checks everything again.
 */
export const cabinFormSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(100, "Use at most 100 characters"),
    max_capacity: z
      .string()
      .trim()
      .regex(/^\d+$/, "Enter a whole number")
      .refine((v) => Number(v) >= 1 && Number(v) <= 50, "Between 1 and 50 people"),
    regular_price: money,
    discount: money,
    image_url: z
      .string()
      .trim()
      .max(2048, "Use at most 2048 characters")
      .refine((v) => v === "" || v.startsWith("https://"), "Use a link that starts with https://"),
  })
  // Numbers only to compare; the strings are what gets sent.
  .refine((v) => Number(v.discount) <= Number(v.regular_price), {
    path: ["discount"],
    message: "The discount can't be higher than the price",
  });

export type CabinFormValues = z.infer<typeof cabinFormSchema>;
