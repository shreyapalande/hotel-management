const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/**
 * A timestamp as a date, e.g. "24 Dec 2026", in the browser's timezone:
 * /me doesn't give the property's timezone yet.
 */
export function formatDate(timestamp: string): string {
  return dateFormat.format(new Date(timestamp));
}
