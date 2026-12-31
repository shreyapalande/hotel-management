import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { useToday } from "../../api/bookings";
import type { Booking } from "../../api/types";
import hills from "../../assets/hills.svg";
import {
  buttonClass,
  emberOutlineButtonClass,
  forestButtonClass,
  primaryButtonClass,
} from "../../components/buttonStyles";
import { formatDate } from "../../components/dates";
import { ErrorState } from "../../components/ErrorState";
import { pageTitleClass } from "../../components/headingStyles";
import { ArrivalsIcon, DeparturesIcon, PlusIcon, StayingIcon } from "../../components/icons";
import { mutedLinkClass, nameLinkClass } from "../../components/linkStyles";
import { Loading } from "../../components/Loading";
import { errorBoxClass, warningTextClass } from "../../components/messageStyles";
import { alreadyCheckedOut, goneFromDemo } from "../bookings/alreadyCheckedOut";
import { CheckInLink } from "../bookings/CheckInLink";
import { CheckOutButton } from "../bookings/CheckOutButton";
import { useCurrentUser } from "../auth/authContext";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";

/** /p/:pid: who arrives, leaves and stays on the hotel's current day. */
export function TodayPage() {
  return (
    <>
      {/* Decoration only, so alt="". Its fixed height is there before the picture
          and the lists are, so nothing moves when they load. */}
      <img
        src={hills}
        alt=""
        data-full-width
        className="col-span-full -mt-8 mb-8 h-[150px] w-full object-cover object-right-bottom lg:h-[210px]"
      />
      <TodayLists />
    </>
  );
}

function TodayLists() {
  const { propertyId } = usePropertyAccess();
  const { is_demo } = useCurrentUser();
  const canCreate = usePermission("booking.create");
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
  const checkOut = (booking: Booking, className: string) => (
    <CheckOutButton
      booking={booking}
      today={date}
      className={className}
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
    <div className="@container flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className={pageTitleClass}>Today, {formatDate(date)}</h2>
          {canCreate && (
            <Link to={`/p/${propertyId}/bookings/new`} className={primaryButtonClass}>
              <PlusIcon />
              New booking
            </Link>
          )}
        </div>
        {today.isError && (
          <p role="status" className={warningTextClass}>
            Couldn&apos;t refresh. These lists may be out of date.
          </p>
        )}
      </div>
      {messages.map((message) => (
        <p key={message} role="alert" className={errorBoxClass}>
          {message}
        </p>
      ))}
      {/* Two columns by the width of this content (@container), not of the window: the
          sidebar takes some. From 60rem a normal row fits with its button beside it.
          items-start: each list keeps its own height when a question opens in the other. */}
      <div className="grid gap-8 @min-[60rem]:grid-cols-2 @min-[60rem]:items-start">
        <BookingGroup
          title="Arrivals"
          icon={<ArrivalsIcon />}
          barClass="bg-arrivals text-forest"
          empty="No arrivals today."
          bookings={arrivals}
          label={(b) => (b.check_in < date ? "Late" : null)}
          action={(b) => <CheckInLink booking={b} today={date} className={forestButtonClass} />}
        />
        <BookingGroup
          title="Departures"
          icon={<DeparturesIcon />}
          barClass="bg-departures text-ember-dark"
          empty="No departures today."
          bookings={departures}
          label={(b) => (b.check_out < date ? "Overdue" : null)}
          action={(b) => checkOut(b, emberOutlineButtonClass)}
        />
      </div>
      <BookingGroup
        title="Staying"
        icon={<StayingIcon />}
        barClass="bg-staying text-muted"
        empty="Nobody is staying on after today."
        bookings={staying}
        action={(b) => checkOut(b, buttonClass)}
        twoColumns
      />
    </div>
  );
}

type BookingGroupProps = {
  title: string;
  icon: ReactNode;
  /** The heading bar's background and text colour. */
  barClass: string;
  empty: string;
  bookings: Booking[];
  /** A small warning next to the guest, or null. */
  label?: (booking: Booking) => string | null;
  action: (booking: Booking) => ReactNode;
  /** The rows in two columns when there's room. */
  twoColumns?: boolean;
};

/** Rows that wrap, not a table: the desk also opens this on a phone. */
function BookingGroup({
  title,
  icon,
  barClass,
  empty,
  bookings,
  label,
  action,
  twoColumns = false,
}: BookingGroupProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <h3
        id={titleId}
        className={`relative flex items-center gap-2 rounded-md px-3 py-2 text-2xl ${barClass}`}
      >
        {icon}
        {/* Read out as "Arrivals (3)"; the 3 on the right is only for the eye. */}
        <span>
          {title} <span className="sr-only">({bookings.length})</span>
        </span>
        <span aria-hidden="true" className="ml-auto">
          {bookings.length}
        </span>
      </h3>
      {bookings.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted">{empty}</p>
      ) : (
        <ul
          className={
            twoColumns
              ? "@min-[60rem]:grid @min-[60rem]:grid-cols-2 @min-[60rem]:items-start @min-[60rem]:gap-x-8"
              : undefined
          }
        >
          {bookings.map((booking) => (
            <li
              key={booking.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-3 py-3 text-sm"
            >
              <BookingSummary booking={booking} label={label?.(booking) ?? null} />
              {action(booking)}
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
    <div className="flex min-w-0 flex-col gap-1">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <Link to={`/p/${propertyId}/guests/${booking.guest.id}`} className={nameLinkClass}>
          {booking.guest.name}
        </Link>
        {label !== null && <span className="font-medium text-ember-dark">{label}</span>}
      </p>
      <p className="text-muted">
        <span>{booking.cabin.name}</span>
        {" · "}
        <Link to={`/p/${propertyId}/bookings/${booking.id}`} className={mutedLinkClass}>
          {formatDate(booking.check_in)} – {formatDate(booking.check_out)}
        </Link>
        {" · "}
        <span className="whitespace-nowrap">
          {booking.num_guests === 1 ? "1 guest" : `${booking.num_guests} guests`}
        </span>
      </p>
    </div>
  );
}
