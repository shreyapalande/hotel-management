import type { ReactNode } from "react";

import type { BookingStatus } from "../../api/types";
import { CancelledIcon } from "../../components/icons";
import { statusLabel } from "./statusLabels";

const dot = "size-2.5 shrink-0 rounded-full";

/** Different shapes, not only colours: a ring, two solid dots and a cross. */
const MARKS: Record<BookingStatus, ReactNode> = {
  unconfirmed: <span aria-hidden="true" className={`${dot} border-2 border-ember`} />,
  checked_in: <span aria-hidden="true" className={`${dot} bg-checked-in`} />,
  checked_out: <span aria-hidden="true" className={`${dot} bg-field`} />,
  cancelled: <CancelledIcon />,
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  return (
    // The font classes: it also sits inside a page title.
    <span
      className={`inline-flex items-center gap-1.5 font-sans text-sm tracking-normal whitespace-nowrap ${
        status === "cancelled" ? "text-muted" : "text-ink"
      }`}
    >
      {MARKS[status]}
      {statusLabel(status)}
    </span>
  );
}
