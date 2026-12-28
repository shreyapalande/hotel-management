import type { Booking } from "../../api/types";

/** The same words whether a 409 or a refreshed list brought the news. */
export function alreadyCheckedOut(booking: Booking): string {
  return `${booking.guest.name} was already checked out of ${booking.cabin.name}.`;
}
