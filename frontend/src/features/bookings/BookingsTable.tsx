import { Link } from "react-router";

import type { Booking } from "../../api/types";
import { formatDate, nightsBetween } from "../../components/dates";
import { listLinkClass } from "../../components/linkStyles";
import { formatMoney } from "../../components/money";
import { SortableHeader } from "../../components/SortableHeader";
import { TableScroll } from "../../components/TableScroll";
import { usePropertyAccess } from "../properties/propertyContext";
import type { BookingListParams } from "./schemas";
import { StatusBadge } from "./StatusBadge";

type Sort = BookingListParams["sort"];

type BookingsTableProps = {
  bookings: Booking[];
  /** Leave out sort and onSort for plain headers (the guest page). */
  sort?: Sort;
  onSort?: (sort: Sort) => void;
  /** False on a guest's own page, where every row is that guest. */
  showGuest?: boolean;
  /** True while the next page or filter loads: the old rows stay, dimmed. */
  stale: boolean;
};

/** Links in the cells, not clickable rows: Dates opens the booking, Guest the guest. */
export function BookingsTable({
  bookings,
  sort,
  onSort,
  showGuest = true,
  stale,
}: BookingsTableProps) {
  const { propertyId } = usePropertyAccess();
  const sortable = sort !== undefined && onSort !== undefined;

  return (
    <TableScroll>
      <table aria-busy={stale} className={`w-full text-left text-sm ${stale ? "opacity-60" : ""}`}>
        <thead className="border-b border-forest text-muted">
          <tr>
            {sortable ? (
              <SortableHeader label="Dates" column="check_in" sort={sort} onSort={onSort} />
            ) : (
              <th className="py-2 font-medium">Dates</th>
            )}
            {showGuest && <th className="py-2 font-medium">Guest</th>}
            <th className="py-2 font-medium">Status</th>
            <th className="py-2 font-medium">Cabin</th>
            <th className="py-2 text-right font-medium max-sm:hidden">Nights</th>
            {sortable ? (
              <SortableHeader label="Total" column="total" sort={sort} onSort={onSort} alignRight />
            ) : (
              <th className="py-2 text-right font-medium">Total</th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {bookings.map((booking) => (
            <tr key={booking.id}>
              <td className="py-2 whitespace-nowrap">
                {/* Two lines on a phone, broken only after the dash. */}
                <Link to={`/p/${propertyId}/bookings/${booking.id}`} className={listLinkClass}>
                  {formatDate(booking.check_in)} –{" "}
                  <span className="max-sm:block">{formatDate(booking.check_out)}</span>
                </Link>
              </td>
              {showGuest && (
                <td className="py-2">
                  <Link
                    to={`/p/${propertyId}/guests/${booking.guest.id}`}
                    className={listLinkClass}
                  >
                    {booking.guest.name}
                  </Link>
                </td>
              )}
              <td className="py-2">
                <StatusBadge status={booking.status} />
              </td>
              <td className="py-2">{booking.cabin.name}</td>
              <td className="py-2 text-right tabular-nums max-sm:hidden">
                {nightsBetween(booking.check_in, booking.check_out)}
              </td>
              <td className="py-2 text-right tabular-nums">{formatMoney(booking.total_price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
