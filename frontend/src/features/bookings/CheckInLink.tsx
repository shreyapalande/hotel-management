import { Link } from "react-router";

import type { Booking } from "../../api/types";
import { buttonClass } from "../../components/buttonStyles";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";

/**
 * To the Check-in page, for members with booking.checkin, from the first day
 * to the last night. `today` is the hotel's date from the server.
 */
export function CheckInLink({
  booking,
  today,
  className = buttonClass,
}: {
  booking: Booking;
  today: string;
  /** Another style from buttonStyles.ts, instead of the normal button. */
  className?: string;
}) {
  const { propertyId } = usePropertyAccess();
  const canCheckIn = usePermission("booking.checkin");
  const open = booking.check_in <= today && today < booking.check_out;

  if (!canCheckIn || booking.status !== "unconfirmed" || !open) {
    return null;
  }
  return (
    <Link to={`/p/${propertyId}/checkin/${booking.id}`} className={className}>
      Check in
    </Link>
  );
}
