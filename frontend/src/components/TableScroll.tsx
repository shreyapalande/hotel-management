import type { ReactNode } from "react";

/**
 * Around every table: on a narrow screen the table scrolls sideways, not the
 * page. The padding leaves room for focus outlines, which would be cut off at
 * the edge. relative: otherwise the table's sr-only texts, which are
 * position: absolute, would escape and widen the page.
 * The space between columns is set here too, for every table at once.
 */
export function TableScroll({ children }: { children: ReactNode }) {
  return (
    <div className="relative -m-1 overflow-x-auto p-1 [&_:is(th,td):not(:last-child)]:pr-4">
      {children}
    </div>
  );
}
