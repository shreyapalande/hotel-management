/**
 * Plain dates ("YYYY-MM-DD", such as check_in) stay strings everywhere: the
 * format sorts and compares correctly as text. new Date("2027-01-05") is
 * midnight UTC, so anything that reads it in the browser's timezone shows
 * January 4 in New York. These helpers only ever read and write it in UTC.
 * Timestamps such as created_at use formatTimestamp instead.
 */

const plainDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** "2027-01-05" -> "Jan 5, 2027", whatever the browser's timezone. */
export function formatDate(iso: string): string {
  return plainDate.format(new Date(iso));
}

/** "2027-01-31" + 1 -> "2027-02-01". n may be negative. */
export function addDays(iso: string, n: number): string {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** Nights from check-in to check-out: "2027-01-05" to "2027-01-08" -> 3. */
export function nightsBetween(checkIn: string, checkOut: string): number {
  const dayMs = 24 * 60 * 60 * 1000;
  // Both are midnight UTC, which has no daylight saving: always whole days.
  return Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / dayMs);
}
