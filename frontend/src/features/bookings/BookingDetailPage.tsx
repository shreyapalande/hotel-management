import { useState } from "react";
import { Link, useParams } from "react-router";

import { useBooking, useCancelBooking, useToday } from "../../api/bookings";
import { ApiError } from "../../api/client";
import { useProperty } from "../../api/properties";
import type { Booking } from "../../api/types";
import {
  buttonClass,
  dangerButtonClass,
  emberOutlineButtonClass,
  forestButtonClass,
} from "../../components/buttonStyles";
import { formatDate, nightsBetween } from "../../components/dates";
import { Detail, DetailList } from "../../components/DetailList";
import { ErrorState } from "../../components/ErrorState";
import { errorMessage } from "../../components/errorMessage";
import { formatHotelTime } from "../../components/formatTimestamp";
import { pageTitleClass } from "../../components/headingStyles";
import { listLinkClass } from "../../components/linkStyles";
import { Loading } from "../../components/Loading";
import { errorBoxClass } from "../../components/messageStyles";
import { formatMoney } from "../../components/money";
import { formatTime } from "../../components/times";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { alreadyCheckedOut } from "./alreadyCheckedOut";
import { BookingNotFound, BookingsLink } from "./BookingNotFound";
import { CheckInLink } from "./CheckInLink";
import { CheckOutButton } from "./CheckOutButton";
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
  // Only for the times: without it the booking still shows.
  const property = useProperty(propertyId);

  // This visit's answer, not a cached one: after a check-in the cache still says
  // "unconfirmed", and the page would offer Check in again.
  if (booking.isPending || !booking.isFetchedAfterMount) {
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
      <BookingsLink />
      <h2 id="booking-title" className={`mb-4 flex flex-wrap items-center gap-3 ${pageTitleClass}`}>
        {data.cabin.name}, {formatDate(data.check_in)} – {formatDate(data.check_out)}
        <StatusBadge status={data.status} />
      </h2>
      <DeskActions booking={data} />

      <DetailList>
        <Detail label="Guest">
          <Link to={`/p/${propertyId}/guests/${data.guest.id}`} className={listLinkClass}>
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
        <Detail label="Total" strong>
          {formatMoney(data.total_price)}
        </Detail>
        <Detail label="Paid">{data.is_paid ? "Yes" : "No"}</Detail>
        {/* pre-line: notes keep their line breaks. */}
        <Detail label="Notes">
          <span className="whitespace-pre-line">{data.notes ?? "—"}</span>
        </Detail>
        {/* On the hotel's clock, so they wait for its timezone. */}
        {property.data !== undefined && (
          <>
            <Moment label="Booked" at={data.created_at} timeZone={property.data.timezone} />
            <Moment label="Checked in" at={data.checked_in_at} timeZone={property.data.timezone} />
            <Moment
              label="Checked out"
              at={data.checked_out_at}
              timeZone={property.data.timezone}
            />
          </>
        )}
      </DetailList>

      {/* Last, also for the Tab key: Check in and Check out are what the page is for. */}
      <div className="mt-8">
        <CancelBooking booking={data} onConflict={() => void booking.refetch()} />
      </div>
    </section>
  );
}

/** Check in or Check out, whichever fits the status and the hotel's date. */
function DeskActions({ booking }: { booking: Booking }) {
  const { propertyId } = usePropertyAccess();
  // For the server's date: the browser's may be another day.
  const today = useToday(propertyId);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  // Checked out while my question was open: a colleague was first.
  const message = asking && booking.status === "checked_out" ? alreadyCheckedOut(booking) : problem;

  return (
    <div className="mb-6 flex flex-col items-start gap-2 empty:hidden">
      {message !== null && (
        <p role="alert" className={errorBoxClass}>
          {message}
        </p>
      )}
      {today.data !== undefined && (
        <>
          <CheckInLink booking={booking} today={today.data.date} className={forestButtonClass} />
          <CheckOutButton
            booking={booking}
            today={today.data.date}
            onProblem={setProblem}
            onAsking={setAsking}
            // As on Today: it stands out only for who leaves today or is overdue.
            className={booking.check_out <= today.data.date ? emberOutlineButtonClass : buttonClass}
          />
        </>
      )}
      {today.data === undefined && today.isError && (
        <p className="text-sm text-muted">
          Couldn&apos;t load the hotel&apos;s date, so check-in and check-out aren&apos;t offered.
        </p>
      )}
    </div>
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
    <div className="flex flex-col items-start gap-2">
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
            className={dangerButtonClass}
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
    <p role="alert" className={errorBoxClass}>
      {errorMessage(error)}
    </p>
  );
}

function Moment({ label, at, timeZone }: { label: string; at: string | null; timeZone: string }) {
  return at === null ? null : <Detail label={label}>{formatHotelTime(at, timeZone)}</Detail>;
}
