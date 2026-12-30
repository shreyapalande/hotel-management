import { Link } from "react-router";

import { textLinkClass } from "../../components/linkStyles";
import { useCurrentUser } from "../auth/authContext";
import { usePropertyAccess } from "../properties/propertyContext";

/**
 * Next to a "not found" message: why something you were just looking at is
 * missing, and a way on. A demo rebuild gives everything new ids. Shows nothing
 * to real users: their bookings, cabins and guests are never deleted.
 */
export function DemoGone({ what }: { what: "booking" | "cabin" | "guest" }) {
  const { is_demo } = useCurrentUser();
  const { propertyId } = usePropertyAccess();
  if (!is_demo) {
    return null;
  }
  return (
    <span>
      The demo was probably reset while you were here, so this {what} is gone.{" "}
      <Link to={`/p/${propertyId}`} className={textLinkClass}>
        Go to Today
      </Link>
    </span>
  );
}
