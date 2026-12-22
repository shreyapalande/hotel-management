import { z } from "zod";

// The backend's PropertyCreate limits, for quick feedback. The backend also
// checks that the timezone exists; a 422 shows under the field.
export const createPropertySchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(200, "Use at most 200 characters"),
  timezone: z.string().trim().min(1, "Enter a timezone").max(64, "Use at most 64 characters"),
});

/** The browser's timezone, e.g. "Europe/Berlin"; UTC if it can't tell. */
export function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
