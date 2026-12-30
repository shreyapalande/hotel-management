import { Link } from "react-router";

import { EmptyState } from "../../components/EmptyState";
import { textLinkClass } from "../../components/linkStyles";
import { DemoGone } from "../demo/DemoGone";
import { usePropertyAccess } from "../properties/propertyContext";

export function BookingNotFound() {
  return (
    <EmptyState title="Booking not found">
      <DemoGone what="booking" />
      <BookingsLink />
    </EmptyState>
  );
}

/** The plain list: Back in the browser is what returns to a filtered one. */
export function BookingsLink() {
  const { propertyId } = usePropertyAccess();
  return (
    <Link to={`/p/${propertyId}/bookings`} className={`mb-4 inline-block text-sm ${textLinkClass}`}>
      ← Bookings
    </Link>
  );
}
