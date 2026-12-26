import type { BookingStatus } from "../../api/types";

const LABELS: Record<BookingStatus, string> = {
  unconfirmed: "Unconfirmed",
  checked_in: "Checked in",
  checked_out: "Checked out",
  cancelled: "Cancelled",
};

export function statusLabel(status: BookingStatus): string {
  return LABELS[status];
}
