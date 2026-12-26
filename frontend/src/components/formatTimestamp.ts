const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/**
 * A timestamp (created_at and the like) as a date, e.g. "24 Dec 2026", in the
 * browser's timezone: /me doesn't give the property's timezone yet. For plain
 * dates such as check_in, use formatDate from ./dates instead.
 */
export function formatTimestamp(timestamp: string): string {
  return dateFormat.format(new Date(timestamp));
}
