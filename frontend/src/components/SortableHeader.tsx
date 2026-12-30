type SortableHeaderProps<C extends string> = {
  label: string;
  column: C;
  /** The list's current sort: "price" ascending, "-price" descending. */
  sort: C | `-${C}`;
  onSort: (next: C | `-${C}`) => void;
  /** Extra explanation, e.g. what "price" sorts by. */
  title?: string;
  /** For columns of numbers. */
  alignRight?: boolean;
  /** For a column the narrow table leaves out: its cells need max-sm:hidden too. */
  hideOnPhones?: boolean;
};

/**
 * A column header that sorts the list. A click sorts ascending; a second
 * click on the same column sorts descending, and a third ascending again.
 */
export function SortableHeader<C extends string>({
  label,
  column,
  sort,
  onSort,
  title,
  alignRight = false,
  hideOnPhones = false,
}: SortableHeaderProps<C>) {
  const direction = sort === column ? "ascending" : sort === `-${column}` ? "descending" : "none";
  const next: C | `-${C}` = sort === column ? `-${column}` : column;

  return (
    <th
      aria-sort={direction}
      className={`py-2 font-medium ${alignRight ? "text-right" : ""} ${hideOnPhones ? "max-sm:hidden" : ""}`}
    >
      <button
        type="button"
        onClick={() => onSort(next)}
        title={title}
        className="inline-flex items-center gap-1 hover:text-ink"
      >
        {label}
        {direction !== "none" && (
          <span aria-hidden="true">{direction === "ascending" ? "▲" : "▼"}</span>
        )}
      </button>
    </th>
  );
}
