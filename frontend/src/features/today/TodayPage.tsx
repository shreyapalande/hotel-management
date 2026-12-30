import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { useToday } from "../../api/bookings";
import type { Booking } from "../../api/types";
import { formatDate } from "../../components/dates";
import { ErrorState } from "../../components/ErrorState";
import { Loading } from "../../components/Loading";
import { alreadyCheckedOut, goneFromDemo } from "../bookings/alreadyCheckedOut";
import { CheckInLink } from "../bookings/CheckInLink";
import { CheckOutButton } from "../bookings/CheckOutButton";
import { useCurrentUser } from "../auth/authContext";
import { usePropertyAccess } from "../properties/propertyContext";

/** /p/:pid: who arrives, leaves and stays on the hotel's current day. */
export function TodayPage() {
  const { propertyId } = usePropertyAccess();
  const { is_demo } = useCurrentUser();
  const today = useToday(propertyId);
  const [problem, setProblem] = useState<string | null>(null);
  // Bookings whose "Check out?" question is open.
  const [asked, setAsked] = useState<Booking[]>([]);

  // Data first: a refresh that fails must not take the lists away.
  if (today.data === undefined) {
    return today.isError ? (
      <ErrorState error={today.error} onRetry={() => void today.refetch()} />
    ) : (
      <Loading label="Loading today…" />
    );
  }

  // The server's date, in the hotel's timezone. Never new Date().
  const { date, arrivals, departures, staying } = today.data;
  // A checked-in booking leaves these two lists only by being checked out. So
  // if one goes while its question is open, a colleague was first.
  const inHouse = (booking: Booking) =>
    [...departures, ...staying].some((b) => b.id === booking.id);
  const messages = [
    ...(problem === null ? [] : [problem]),
    ...asked.filter((b) => !inHouse(b)).map(is_demo ? goneFromDemo : alreadyCheckedOut),
  ];
  const checkOut = (booking: Booking) => (
    <CheckOutButton
      booking={booking}
      today={date}
      onProblem={setProblem}
      onAsking={(open) =>
        // Also forgets the ones that are gone: their message has been read.
        setAsked([
          ...asked.filter((b) => b.id !== booking.id && inHouse(b)),
          ...(open ? [booking] : []),
        ])
      }
    />
  );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-xl font-semibold text-gray-900">Today, {formatDate(date)}</h2>
        {today.isError && (
          <p role="status" className="text-sm text-amber-900">
            Couldn&apos;t refresh. These lists may be out of date.
          </p>
        )}
      </div>
      {messages.map((message) => (
        <p key={message} role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {message}
        </p>
      ))}
      <BookingGroup
        title="Arrivals"
        empty="No arrivals today."
        bookings={arrivals}
        label={(b) => (b.check_in < date ? "Late" : null)}
        action={(b) => <CheckInLink booking={b} today={date} />}
      />
      <BookingGroup
        title="Departures"
        empty="No departures today."
        bookings={departures}
        label={(b) => (b.check_out < date ? "Overdue" : null)}
        action={checkOut}
      />
      <BookingGroup
        title="Staying"
        empty="Nobody is staying on after today."
        bookings={staying}
        action={checkOut}
      />
    </div>
  );
}

type BookingGroupProps = {
  title: string;
  empty: string;
  bookings: Booking[];
  /** A small warning next to the cabin, or null. */
  label?: (booking: Booking) => string | null;
  action?: (booking: Booking) => ReactNode;
};

/** Rows that wrap, not a table: the desk also opens this on a phone. */
function BookingGroup({ title, empty, bookings, label, action }: BookingGroupProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <h3 id={titleId} className="border-b border-gray-200 pb-2 font-medium text-gray-900">
        {title} ({bookings.length})
      </h3>
      {bookings.length === 0 ? (
        <p className="py-3 text-sm text-gray-600">{empty}</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {bookings.map((booking) => (
            <li
              key={booking.id}
              className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 text-sm"
            >
              <BookingSummary booking={booking} label={label?.(booking) ?? null} />
              {action?.(booking)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BookingSummary({ booking, label }: { booking: Booking; label: string | null }) {
  const { propertyId } = usePropertyAccess();
  return (
    <div className="flex flex-col gap-1">
      <p className="flex flex-wrap items-center gap-x-2">
        <span className="font-medium text-gray-900">{booking.cabin.name}</span>
        <Link
          to={`/p/${propertyId}/guests/${booking.guest.id}`}
          className="text-blue-700 hover:underline"
        >
          {booking.guest.name}
        </Link>
        {label !== null && (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
            {label}
          </span>
        )}
      </p>
      <p className="text-gray-600">
        <Link
          to={`/p/${propertyId}/bookings/${booking.id}`}
          className="text-blue-700 hover:underline"
        >
          {formatDate(booking.check_in)} – {formatDate(booking.check_out)}
        </Link>
        {" · "}
        {booking.num_guests === 1 ? "1 guest" : `${booking.num_guests} guests`}
      </p>
    </div>
  );
}
