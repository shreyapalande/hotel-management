/**
 * "15:00:00" → "15:00". The API sends seconds, a time input gives none: cut
 * them in this one place, or an untouched time looks changed. A hotel's local
 * wall-clock time, so never through Date.
 */
export function formatTime(value: string): string {
  return value.slice(0, 5);
}
