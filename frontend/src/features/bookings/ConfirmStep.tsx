import { useEffect, useEffectEvent, useState } from "react";

import { useAvailability, useCreateBooking } from "../../api/bookings";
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

type ConfirmStepProps = {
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
export function ConfirmStep({ query, cabinId, guestId, onSendBack, onBooked }: ConfirmStepProps) {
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

function Summary({
  query,
  item,
  guestId,
  guestName,
  onSendBack,
  onBooked,
}: {
  query: AvailabilityQuery;
  item: AvailabilityItem;
  guestId: number;
  guestName: string;
  onSendBack: (sendBack: SendBack) => void;
  onBooked: (booking: Booking) => void;
}) {
  const { propertyId } = usePropertyAccess();
  const create = useCreateBooking(propertyId);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { cabin, nights, cabin_price, extras_price, total_price } = item;

  async function confirm() {
    setError(null);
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
      onBooked(booking);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      if (code === "BOOKING_OVERLAP") {
        onSendBack({
          step: "cabin",
          notice: `${cabin.name} was just booked for these dates. Pick another cabin.`,
        });
      } else if (code === "CABIN_ARCHIVED") {
        onSendBack({ step: "cabin", notice: errorMessage(e) });
      } else if (code === "CABIN_NOT_FOUND") {
        onSendBack({ ...NOT_AVAILABLE, gone: "cabin" });
      } else if (code === "GUEST_NOT_FOUND") {
        onSendBack({
          step: "guest",
          notice: "That guest wasn't found. Pick a guest.",
          gone: "guest",
        });
      } else {
        setError(errorMessage(e));
      }
    }
  }

  return (
    <div className="flex max-w-lg flex-col gap-4">
      {error !== null && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-gray-600">Guest</dt>
        <dd className="text-gray-900">{guestName}</dd>
        <dt className="text-gray-600">Cabin</dt>
        <dd className="text-gray-900">{cabin.name}</dd>
        <dt className="text-gray-600">Dates</dt>
        <dd className="text-gray-900">
          {formatDate(query.check_in)} – {formatDate(query.check_out)} (
          {nights === 1 ? "1 night" : `${nights} nights`})
        </dd>
        <dt className="text-gray-600">Guests</dt>
        <dd className="text-gray-900">{query.num_guests}</dd>
        <dt className="text-gray-600">Cabin price</dt>
        <dd className="text-gray-900">{formatMoney(cabin_price)}</dd>
        <dt className="text-gray-600">Breakfast</dt>
        <dd className="text-gray-900">
          {query.has_breakfast ? formatMoney(extras_price) : "Not included"}
        </dd>
        <dt className="font-medium text-gray-900">Total</dt>
        <dd className="font-medium text-gray-900">{formatMoney(total_price)}</dd>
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
