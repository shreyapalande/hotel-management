import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";

import { useBooking, useCancelBooking } from "../../api/bookings";
import { ApiError } from "../../api/client";
import { useProperty } from "../../api/properties";
import type { Booking } from "../../api/types";
import { buttonClass } from "../../components/buttonStyles";
import { formatDate, nightsBetween } from "../../components/dates";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { errorMessage } from "../../components/errorMessage";
import { formatTimestamp } from "../../components/formatTimestamp";
import { Loading } from "../../components/Loading";
import { formatMoney } from "../../components/money";
import { formatTime } from "../../components/times";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { StatusBadge } from "./StatusBadge";

/** /p/:pid/bookings/:bookingId. Only a whole number above 0 is asked for. */
export function BookingDetailPage() {
  const { bookingId } = useParams();
  const id = Number(bookingId);
  if (!Number.isSafeInteger(id) || id < 1) {
    return <BookingNotFound />;
  }
  // key: another booking starts fresh (no half-confirmed cancel from the last one).
  return <BookingDetail key={id} bookingId={id} />;
}

function BookingDetail({ bookingId }: { bookingId: number }) {
  const { propertyId } = usePropertyAccess();
  const booking = useBooking(propertyId, bookingId);
  // Only for the two times: without it the booking still shows.
  const property = useProperty(propertyId);

  if (booking.isPending) {
    return <Loading label="Loading booking…" />;
  }
  if (booking.isError) {
    // 404 covers another property's booking too: the backend doesn't say which.
    if (booking.error instanceof ApiError && booking.error.status === 404) {
      return <BookingNotFound />;
    }
    return <ErrorState error={booking.error} onRetry={() => void booking.refetch()} />;
  }

  const { data } = booking;
  const nights = nightsBetween(data.check_in, data.check_out);
  return (
    <section aria-labelledby="booking-title">
      <BackLink />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <h2
          id="booking-title"
          className="flex items-center gap-3 text-xl font-semibold text-gray-900"
        >
          {data.cabin.name}, {formatDate(data.check_in)} – {formatDate(data.check_out)}
          <StatusBadge status={data.status} />
        </h2>
        <CancelBooking booking={data} onConflict={() => void booking.refetch()} />
      </div>

      <dl className="grid max-w-xl grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
        <Detail label="Guest">
          <Link
            to={`/p/${propertyId}/guests/${data.guest.id}`}
            className="text-blue-700 hover:underline"
          >
            {data.guest.name}
          </Link>
        </Detail>
        <Detail label="Cabin">{data.cabin.name}</Detail>
        <Detail label="Dates">
          {formatDate(data.check_in)} – {formatDate(data.check_out)} (
          {nights === 1 ? "1 night" : `${nights} nights`})
        </Detail>
        {property.data !== undefined && (
          <Detail label="Times">
            <span className="block">Check-in from {formatTime(property.data.check_in_time)}</span>
            <span className="block">Check-out by {formatTime(property.data.check_out_time)}</span>
          </Detail>
        )}
        <Detail label="Guests">{data.num_guests}</Detail>
        {/* The server's prices: copied onto the booking, never recalculated here. */}
        <Detail label="Cabin price">{formatMoney(data.cabin_price)}</Detail>
        <Detail label="Breakfast">
          {data.has_breakfast ? formatMoney(data.extras_price) : "Not included"}
        </Detail>
        <Detail label="Total">
          <span className="font-medium">{formatMoney(data.total_price)}</span>
        </Detail>
        <Detail label="Paid">{data.is_paid ? "Yes" : "No"}</Detail>
        {/* pre-line: notes keep their line breaks. */}
        <Detail label="Notes">
          <span className="whitespace-pre-line">{data.notes ?? "—"}</span>
        </Detail>
        <Detail label="Booked">{formatTimestamp(data.created_at)}</Detail>
        {data.checked_in_at !== null && (
          <Detail label="Checked in">{formatTimestamp(data.checked_in_at)}</Detail>
        )}
        {data.checked_out_at !== null && (
          <Detail label="Checked out">{formatTimestamp(data.checked_out_at)}</Detail>
        )}
      </dl>
    </section>
  );
}

/**
 * Asks first: "Cancel booking" turns into "Confirm cancel" and "Keep booking".
 * Shown only to members with booking.cancel, and only while unconfirmed (the
 * backend refuses the rest with 409 INVALID_STATUS).
 */
function CancelBooking({ booking, onConflict }: { booking: Booking; onConflict: () => void }) {
  const { propertyId } = usePropertyAccess();
  const canCancel = usePermission("booking.cancel");
  const cancel = useCancelBooking(propertyId);
  const [confirming, setConfirming] = useState(false);

  if (!canCancel || booking.status !== "unconfirmed") {
    // An error from a cancel that just failed still needs to show.
    return cancel.isError ? <CancelError error={cancel.error} /> : null;
  }
  return (
    <div className="flex flex-col items-end gap-2">
      {cancel.isError && <CancelError error={cancel.error} />}
      {confirming ? (
        <span className="inline-flex gap-2">
          {/* Disabled while the request runs: no second cancel on a double click. */}
          <button
            type="button"
            disabled={cancel.isPending}
            onClick={() =>
              cancel.mutate(booking.id, {
                onSettled: () => setConfirming(false),
                // Someone else changed it first (409): show what it is now.
                onError: onConflict,
              })
            }
            className={`${buttonClass} border-red-300 text-red-700`}
          >
            {cancel.isPending ? "Cancelling…" : "Confirm cancel"}
          </button>
          <button
            type="button"
            disabled={cancel.isPending}
            onClick={() => setConfirming(false)}
            className={buttonClass}
          >
            Keep booking
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={buttonClass}>
          Cancel booking
        </button>
      )}
    </div>
  );
}

function CancelError({ error }: { error: unknown }) {
  return (
    <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
      {errorMessage(error)}
    </p>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="font-medium text-gray-600">{label}</dt>
      <dd className="text-gray-900">{children}</dd>
    </>
  );
}

function BookingNotFound() {
  return (
    <EmptyState title="Booking not found">
      <BackLink />
    </EmptyState>
  );
}

/** The plain list: Back in the browser is what returns to a filtered one. */
function BackLink() {
  const { propertyId } = usePropertyAccess();
  return (
    <Link
      to={`/p/${propertyId}/bookings`}
      className="mb-4 inline-block text-sm text-blue-700 hover:underline"
    >
      ← Bookings
    </Link>
  );
}
