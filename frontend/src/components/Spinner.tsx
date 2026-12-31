/** Always next to a text that says what is going on, so screen readers skip it. */
export function Spinner({ size = "size-6" }: { size?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`${size} shrink-0 animate-spin rounded-full border-2 border-line border-t-muted`}
    />
  );
}
