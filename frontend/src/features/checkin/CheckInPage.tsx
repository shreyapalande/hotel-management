import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { useBooking, useCheckInQuote, useToday } from "../../api/bookings";
import { ApiError } from "../../api/client";
import type { Booking } from "../../api/types";
import { formatDate } from "../../components/dates";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { Forbidden } from "../../components/Forbidden";
import { pageTitleClass } from "../../components/headingStyles";
import { textLinkClass } from "../../components/linkStyles";
import { Loading } from "../../components/Loading";
import { noticeBoxClass } from "../../components/messageStyles";
import { BookingNotFound } from "../bookings/BookingNotFound";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { CheckInForm } from "./CheckInForm";

/** /p/:pid/checkin/:bookingId, for members with booking.checkin. */
export function CheckInPage() {
  const { bookingId } = useParams();
  const id = Number(bookingId);
  if (!usePermission("booking.checkin")) {
    return <Forbidden />;
  }
  if (!Number.isSafeInteger(id) || id < 1) {
    return <BookingNotFound />;
  }
  return <CheckIn key={id} bookingId={id} />;
}

const LOST = "The connection failed, so we don't know whether the check-in was saved.";

function CheckIn({ bookingId }: { bookingId: number }) {
  const { propertyId } = usePropertyAccess();
  const navigate = useNavigate();
  // Not refetched behind the page's back: this answer decides what the page
  // shows, and after my own check-in it would say "already checked in".
  const booking = useBooking(propertyId, bookingId, { refetchInBackground: false });
  const quote = useCheckInQuote(propertyId, bookingId);
  const today = useToday(propertyId);
  const [notice, setNotice] = useState<string | null>(null);
  // After a lost connection, until the reloaded booking shows what happened.
  const [unsure, setUnsure] = useState(false);

  async function reloadAfterLostConnection() {
    setUnsure(true);
    setNotice(`${LOST} Reloading the booking…`);
    const result = await booking.refetch();
    if (!result.isSuccess) {
      setNotice(`${LOST} Reload the booking before you try again.`);
      return;
    }
    setUnsure(false);
    setNotice(
      result.data.status === "unconfirmed"
        ? "The connection failed, so we reloaded the booking. It isn't checked in: you can try again."
        : "The connection failed, so we reloaded the booking. This is what it says now:",
    );
  }

  return (
    <section aria-labelledby="checkin-title" className="flex max-w-lg flex-col gap-6">
      <h2 id="checkin-title" className={pageTitleClass}>
        Check in
      </h2>
      {notice !== null && (
        <p role="alert" className={noticeBoxClass}>
          {notice}
        </p>
      )}
      {content()}
    </section>
  );

  function content() {
    if (booking.isError) {
      if (booking.error instanceof ApiError && booking.error.status === 404) {
        return <BookingNotFound />;
      }
      return (
        <ErrorState
          error={booking.error}
          onRetry={() => void (unsure ? reloadAfterLostConnection() : booking.refetch())}
        />
      );
    }
    // This visit's answer, never one from the cache.
    if (booking.isPending || !booking.isFetchedAfterMount || today.isPending) {
      return <Loading label="Loading booking…" />;
    }
    const refusal = whyNot(booking.data, today.data?.date);
    if (refusal !== null) {
      return (
        <EmptyState title={refusal}>
          <Link to={`/p/${propertyId}/bookings/${bookingId}`} className={textLinkClass}>
            See the booking
          </Link>
        </EmptyState>
      );
    }
    if (quote.isError) {
      return <ErrorState error={quote.error} onRetry={() => void quote.refetch()} />;
    }
    if (quote.isPending) {
      return <Loading label="Loading the price…" />;
    }
    return (
      <CheckInForm
        booking={booking.data}
        quote={quote.data}
        blocked={unsure}
        onSubmit={() => setNotice(null)}
        // Leaves first. Nothing on this page may refetch or write the booking
        // before that; the booking page loads it fresh. replace: Back must not
        // return to a check-in that is done.
        onCheckedIn={() =>
          void navigate(`/p/${propertyId}/bookings/${bookingId}`, { replace: true })
        }
        onLostConnection={() => void reloadAfterLostConnection()}
        onBookingChanged={() => void booking.refetch()}
        reloadQuote={async () => (await quote.refetch()).data}
      />
    );
  }
}

/** Why there is nothing to check in, or null. Without a date, the server decides. */
function whyNot(booking: Booking, today: string | undefined): string | null {
  switch (booking.status) {
    case "checked_in":
      return "This booking is already checked in";
    case "checked_out":
      return "This booking is already checked out";
    case "cancelled":
      return "This booking was cancelled";
    case "unconfirmed":
      if (today === undefined) return null;
      if (today < booking.check_in) return tooEarly(booking);
      if (today >= booking.check_out) return stayEnded(booking);
      return null;
  }
}

function tooEarly(booking: Booking): string {
  return `This stay begins on ${formatDate(booking.check_in)}`;
}

function stayEnded(booking: Booking): string {
  return `This stay ended on ${formatDate(booking.check_out)}`;
}
