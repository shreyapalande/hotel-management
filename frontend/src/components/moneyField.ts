import { z } from "zod";

// Matches the backend's NUMERIC(10, 2): up to 8 digits, then up to 2 decimals.
// Stays the text the user typed: money is sent as that string.
export const moneyField = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter an amount like 120 or 120.50");
