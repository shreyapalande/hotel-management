import type { Booking } from "../../api/types";

/** The same words whether a 409 or a refreshed list brought the news. */
export function alreadyCheckedOut(booking: Booking): string {
  return `${booking.guest.name} was already checked out of ${booking.cabin.name}.`;
}

/** The demo version, when a refreshed list lost a guest: a reset does that too. */
export function goneFromDemo(booking: Booking): string {
  return `${booking.guest.name} is no longer in ${booking.cabin.name}: another visitor checked them out, or the demo was reset.`;
}
