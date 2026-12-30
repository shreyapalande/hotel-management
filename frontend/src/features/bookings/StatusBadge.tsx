import type { BookingStatus } from "../../api/types";
import { statusLabel } from "./statusLabels";

const COLORS: Record<BookingStatus, string> = {
  unconfirmed: "bg-blue-50 text-blue-800",
  checked_in: "bg-green-50 text-green-800",
  checked_out: "bg-gray-100 text-gray-700",
  cancelled: "bg-red-50 text-red-800",
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  return (
    <span className={`rounded-full px-2 py-0.5 font-sans text-xs font-medium ${COLORS[status]}`}>
      {statusLabel(status)}
    </span>
  );
}
