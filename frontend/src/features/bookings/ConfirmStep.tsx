import { useEffect, useEffectEvent, useState } from "react";

import { useAvailability, type useCreateBooking } from "../../api/bookings";
import { useCabin } from "../../api/cabins";
import { ApiError } from "../../api/client";
import { useGuest } from "../../api/guests";
import type { AvailabilityItem, AvailabilityQuery, Booking } from "../../api/types";
import { primaryButtonClass } from "../../components/buttonStyles";
import { formatDate } from "../../components/dates";
import { ErrorState } from "../../components/ErrorState";
import { errorMessage } from "../../components/errorMessage";
import { Loading } from "../../components/Loading";
import { formatMoney } from "../../components/money";
import { TextAreaField } from "../../components/TextAreaField";
import { useCurrentUser } from "../auth/authContext";
import { usePropertyAccess } from "../properties/propertyContext";

/** Where a failed confirm sends you, with the message to show there. */
export type SendBack = {
  step: "cabin" | "guest";
  notice: string;
  /** It no longer exists, not only "isn't free". */
  gone?: "cabin" | "guest";
};

/** Where the user is when a save is answered: the browser's Back works while it runs. */
export type Whereabouts = "confirm" | "another step" | "left";

/** The save itself, which belongs to the page: it can outlive this step. */
type SaveProps = {
  create: ReturnType<typeof useCreateBooking>;
  trackUser: () => () => Whereabouts;
  /** Shown above whichever step is open; null clears it. */
  onProblem: (message: string | null) => void;
};

type ConfirmStepProps = SaveProps & {
  query: AvailabilityQuery;
  cabinId: number;
  guestId: number;
  /** The URL's cabin or guest can't be booked: go back to that step. */
  onSendBack: (sendBack: SendBack) => void;
  onBooked: (booking: Booking) => void;
};

/**
 * The summary and Confirm. The cabin's name and prices come from the same
 * availability answer the cabin step showed, so this page never adds up money,
 * and a cabin_id that isn't free (or doesn't exist) is noticed here.
 */
export function ConfirmStep({
  query,
  cabinId,
  guestId,
  onSendBack,
  onBooked,
  ...save
}: ConfirmStepProps) {
  const { propertyId } = usePropertyAccess();
  const available = useAvailability(propertyId, query);
  const guest = useGuest(propertyId, guestId);
  const { is_demo } = useCurrentUser();

  if (available.isPending || guest.isPending) {
    return <Loading label="Loading the booking…" />;
  }
  if (available.isError) {
    // A 422 means the dates are no longer valid (e.g. check-in is now in the past).
    if (available.error instanceof ApiError && available.error.status === 422) {
      return (
        <SendBackNow
          to={{ step: "cabin", notice: available.error.message }}
          onSendBack={onSendBack}
        />
      );
    }
    return <ErrorState error={available.error} onRetry={() => void available.refetch()} />;
  }
  if (guest.isError) {
    if (guest.error instanceof ApiError && guest.error.status === 404) {
      return (
        <SendBackNow
          to={{ step: "guest", notice: "That guest wasn't found. Pick a guest.", gone: "guest" }}
          onSendBack={onSendBack}
        />
      );
    }
    return <ErrorState error={guest.error} onRetry={() => void guest.refetch()} />;
  }
  const item = available.data.find((a) => a.cabin.id === cabinId);
  if (item === undefined) {
    // Booked by someone else, or (only in the demo) gone after a reset.
    return is_demo ? (
      <DemoCabinMissing cabinId={cabinId} onSendBack={onSendBack} />
    ) : (
      <SendBackNow to={NOT_AVAILABLE} onSendBack={onSendBack} />
    );
  }

  return (
    <Summary
      query={query}
      item={item}
      guestId={guestId}
      guestName={guest.data.full_name}
      onSendBack={onSendBack}
      onBooked={onBooked}
      {...save}
    />
  );
}

const NOT_AVAILABLE: SendBack = {
  step: "cabin",
  notice: "That cabin isn't available for these dates any more. Pick another cabin.",
};

function DemoCabinMissing({
  cabinId,
  onSendBack,
}: {
  cabinId: number;
  onSendBack: (sendBack: SendBack) => void;
}) {
  const { propertyId } = usePropertyAccess();
  const cabin = useCabin(propertyId, cabinId);
  if (cabin.isFetching) {
    return <Loading />;
  }
  const gone = cabin.error instanceof ApiError && cabin.error.status === 404;
  return (
    <SendBackNow
      to={gone ? { ...NOT_AVAILABLE, gone: "cabin" } : NOT_AVAILABLE}
      onSendBack={onSendBack}
    />
  );
}

/**
 * Sends you back as soon as it shows, the way <Navigate> does (an effect: a
 * render must not navigate). The page changes the URL with a replace, so Back
 * doesn't return to this dead end.
 */
function SendBackNow({
  to,
  onSendBack,
}: {
  to: SendBack;
  onSendBack: (sendBack: SendBack) => void;
}) {
  const sendBack = useEffectEvent(() => onSendBack(to));
  useEffect(() => sendBack(), []);
  return <Loading />;
}

/** The step to go back to after a refused booking, or null if trying again may help. */
function sendBackFor(error: unknown, cabinName: string): SendBack | null {
  switch (error instanceof ApiError ? error.code : undefined) {
    case "BOOKING_OVERLAP":
      return {
        step: "cabin",
        notice: `${cabinName} was just booked for these dates. Pick another cabin.`,
      };
    case "CABIN_ARCHIVED":
      return { step: "cabin", notice: errorMessage(error) };
    case "CABIN_NOT_FOUND":
      return { ...NOT_AVAILABLE, gone: "cabin" };
    case "GUEST_NOT_FOUND":
      return {
        step: "guest",
        notice: "That guest wasn't found. Pick a guest.",
        gone: "guest",
      };
    default:
      return null;
  }
}

function Summary({
  query,
  item,
  guestId,
  guestName,
  onSendBack,
  onBooked,
  create,
  trackUser,
  onProblem,
}: SaveProps & {
  query: AvailabilityQuery;
  item: AvailabilityItem;
  guestId: number;
  guestName: string;
  onSendBack: (sendBack: SendBack) => void;
  onBooked: (booking: Booking) => void;
}) {
  const [notes, setNotes] = useState("");
  const { cabin, nights, cabin_price, extras_price, total_price } = item;

  async function confirm() {
    const whereIsUser = trackUser();
    onProblem(null);
    try {
      const booking = await create.mutateAsync({
        cabin_id: cabin.id,
        guest_id: guestId,
        check_in: query.check_in,
        check_out: query.check_out,
        num_guests: query.num_guests,
        has_breakfast: query.has_breakfast ?? false,
        // Blank is saved as null by the server anyway; leave it out.
        ...(notes.trim() !== "" && { notes }),
      });
      // Not when they've gone to another page: don't pull them away from it.
      if (whereIsUser() !== "left") {
        onBooked(booking);
      }
    } catch (e) {
      const user = whereIsUser();
      if (user === "left") return; // Sending them back would pull them away too.
      const back = sendBackFor(e, cabin.name);
      if (user === "another step") {
        // Only say so: the draft and the step they're on now are theirs.
        onProblem(back?.notice ?? `Couldn't book ${cabin.name}. ${errorMessage(e)}`);
      } else if (back !== null) {
        onSendBack(back);
      } else {
        onProblem(errorMessage(e));
      }
    }
  }

  return (
    <div className="flex max-w-lg flex-col gap-6">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted">Guest</dt>
        <dd className="text-ink">{guestName}</dd>
        <dt className="text-muted">Cabin</dt>
        <dd className="text-ink">{cabin.name}</dd>
        <dt className="text-muted">Dates</dt>
        <dd className="text-ink">
          {formatDate(query.check_in)} – {formatDate(query.check_out)} (
          {nights === 1 ? "1 night" : `${nights} nights`})
        </dd>
        <dt className="text-muted">Guests</dt>
        <dd className="text-ink">{query.num_guests}</dd>
        <dt className="text-muted">Cabin price</dt>
        <dd className="text-ink">{formatMoney(cabin_price)}</dd>
        <dt className="text-muted">Breakfast</dt>
        <dd className="text-ink">
          {query.has_breakfast ? formatMoney(extras_price) : "Not included"}
        </dd>
        <dt className="font-medium text-ink">Total</dt>
        <dd className="font-medium text-ink">{formatMoney(total_price)}</dd>
      </dl>
      <TextAreaField
        label="Notes (optional)"
        rows={3}
        maxLength={2000}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <div>
        {/* Disabled while the request runs: a double click would otherwise book
            the cabin, then report that it was just taken. */}
        <button
          type="button"
          onClick={() => void confirm()}
          disabled={create.isPending}
          className={primaryButtonClass}
        >
          {create.isPending ? "Booking…" : "Confirm booking"}
        </button>
      </div>
    </div>
  );
}
