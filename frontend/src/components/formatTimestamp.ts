const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/**
 * A timestamp (created_at and the like) as a date, e.g. "24 Dec 2026", in the
 * browser's timezone. For what happened at the hotel, use formatHotelTime. For
 * plain dates such as check_in, use formatDate from ./dates instead.
 */
export function formatTimestamp(timestamp: string): string {
  return dateFormat.format(new Date(timestamp));
}

/**
 * A real moment at the hotel, on the hotel's clock: "Dec 28, 2026, 4:42 PM".
 * A Manager on holiday must see hotel time, not their own.
 */
export function formatHotelTime(timestamp: string, timeZone: string): string {
  const options = { dateStyle: "medium", timeStyle: "short" } as const;
  try {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone }).format(new Date(timestamp));
  } catch {
    // A timezone the server knows and this browser doesn't throws a RangeError.
    const utc = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
    return `${utc.format(new Date(timestamp))} UTC`;
  }
}
