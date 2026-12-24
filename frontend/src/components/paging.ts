/** The last page that has rows: where a "page past the end" message links to. */
export function lastPage(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}
