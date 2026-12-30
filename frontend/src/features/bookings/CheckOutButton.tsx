import { useState } from "react";

import { useCheckOut } from "../../api/bookings";
import { ApiError } from "../../api/client";
import type { Booking } from "../../api/types";
import { buttonClass } from "../../components/buttonStyles";
import { formatDate } from "../../components/dates";
import { errorMessage } from "../../components/errorMessage";
import { useCurrentUser } from "../auth/authContext";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { alreadyCheckedOut } from "./alreadyCheckedOut";

type CheckOutButtonProps = {
  booking: Booking;
  /** The hotel's date from the server, never the browser's. */
  today: string;
  /**
   * A failed check-out, as a message; null when a new try starts. The parent
   * shows it: after a 409 the refreshed list drops this row, and an error in
   * here would go with it.
   */
  onProblem: (message: string | null) => void;
  /**
   * The question opened (true), or closed because it was answered (false). If
   * a refresh drops the row in between, someone else checked the guest out,
   * and only the parent is still there to say so.
   */
  onAsking: (open: boolean) => void;
};

/**
 * Asks first, because a check-out can't be undone. Shown only to members with
 * booking.checkout, and only for a guest who is checked in.
 */
export function CheckOutButton({ booking, today, onProblem, onAsking }: CheckOutButtonProps) {
  const { propertyId } = usePropertyAccess();
  const { is_demo } = useCurrentUser();
  const canCheckOut = usePermission("booking.checkout");
  const checkOut = useCheckOut(propertyId);
  const [confirming, setConfirming] = useState(false);

  if (!canCheckOut || booking.status !== "checked_in") {
    return null;
  }

  function ask(open: boolean) {
    setConfirming(open);
    onAsking(open);
  }

  async function confirm() {
    onProblem(null);
    // Before the request, not after: a minute refresh can drop this row while
    // it runs, and my own check-out must not look like someone else's.
    onAsking(false);
    try {
      // mutateAsync, not mutate's callbacks: those are skipped once this row is gone.
      await checkOut.mutateAsync(booking.id);
    } catch (error) {
      onProblem(problem(booking, error, is_demo));
    }
    setConfirming(false);
  }

  if (!confirming) {
    return (
      <button type="button" onClick={() => ask(true)} className={buttonClass}>
        Check out
      </button>
    );
  }
  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      {today < booking.check_out && (
        <p className="text-sm text-amber-900">
          This guest is booked until {formatDate(booking.check_out)}. The remaining nights will be
          free to book.
        </p>
      )}
      <span className="inline-flex gap-2">
        {/* Disabled while the request runs: no second check-out on a double click. */}
        <button
          type="button"
          disabled={checkOut.isPending}
          onClick={() => void confirm()}
          className={`${buttonClass} border-red-300 text-red-700`}
        >
          {checkOut.isPending ? "Checking out…" : "Confirm check-out"}
        </button>
        <button
          type="button"
          disabled={checkOut.isPending}
          onClick={() => ask(false)}
          className={buttonClass}
        >
          Keep checked in
        </button>
      </span>
    </div>
  );
}

function problem(booking: Booking, error: unknown, isDemo: boolean): string {
  // Only a demo reset deletes bookings. Today is then already showing the new ones.
  if (isDemo && error instanceof ApiError && error.status === 404) {
    return `${booking.guest.name}'s booking is gone: the demo was reset while you were here. Today now shows the new bookings.`;
  }
  // A checked-in booking can only become checked out: a colleague was first.
  if (error instanceof ApiError && error.code === "INVALID_STATUS") {
    return alreadyCheckedOut(booking);
  }
  return `Couldn't check out ${booking.guest.name} from ${booking.cabin.name}. ${errorMessage(error)}`;
}
