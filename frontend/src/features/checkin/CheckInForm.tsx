import { useState, type ReactNode } from "react";
import { Link } from "react-router";

import { useCheckIn } from "../../api/bookings";
import { ApiError } from "../../api/client";
import type { Booking, CheckInQuote } from "../../api/types";
import { largePrimaryButtonClass } from "../../components/buttonStyles";
import { formatDate } from "../../components/dates";
import { Detail, DetailList } from "../../components/DetailList";
import { errorMessage } from "../../components/errorMessage";
import { textLinkClass } from "../../components/linkStyles";
import { errorBoxClass } from "../../components/messageStyles";
import { formatMoney } from "../../components/money";
import { usePropertyAccess } from "../properties/propertyContext";

type CheckInFormProps = {
  booking: Booking;
  quote: CheckInQuote;
  /** True while nobody knows whether the last try was saved. */
  blocked: boolean;
  onSubmit: () => void;
  onCheckedIn: () => void;
  /** No usable answer: it may or may not have been saved. */
  onLostConnection: () => void;
  /** Someone else changed the booking: load it again. */
  onBookingChanged: () => void;
  /** The new prices, or undefined if they couldn't be loaded. */
  reloadQuote: () => Promise<CheckInQuote | undefined>;
};

/** The server's total: this page never adds up money. */
function totalOf(quote: CheckInQuote, addBreakfast: boolean): string {
  return (addBreakfast ? quote.total_with_breakfast : null) ?? quote.total;
}

export function CheckInForm({
  booking,
  quote,
  blocked,
  onSubmit,
  onCheckedIn,
  onLostConnection,
  onBookingChanged,
  reloadQuote,
}: CheckInFormProps) {
  const { propertyId } = usePropertyAccess();
  const checkIn = useCheckIn(propertyId);
  const [addBreakfast, setAddBreakfast] = useState(false);
  // The amount that was ticked, not just "ticked": if the total changes for
  // any reason, the tick no longer fits it and goes away.
  const [paidAmount, setPaidAmount] = useState<string | null>(null);
  const [error, setError] = useState<ReactNode>(null);

  const total = totalOf(quote, addBreakfast);
  const paid = paidAmount === total;
  // isSuccess too: between the answer and leaving, the button must not come back.
  const busy = checkIn.isPending || checkIn.isSuccess;

  async function submit() {
    setError(null);
    onSubmit();
    try {
      await checkIn.mutateAsync({
        bookingId: booking.id,
        add_breakfast: addBreakfast && quote.total_with_breakfast !== null,
        amount_paid: total,
      });
    } catch (e) {
      await explain(e);
      return;
    }
    onCheckedIn();
  }

  async function explain(e: unknown) {
    // No answer, or a server that broke halfway: it may have been saved.
    if (!(e instanceof ApiError) || e.status >= 500) {
      setPaidAmount(null);
      onLostConnection();
      return;
    }
    switch (e.code) {
      case "TOTAL_CHANGED": {
        setPaidAmount(null);
        const fresh = await reloadQuote();
        if (fresh !== undefined) {
          setError(
            `The total has changed to ${formatMoney(totalOf(fresh, addBreakfast))}. Check the payment again.`,
          );
        }
        return;
      }
      case "CABIN_OCCUPIED":
        setError(
          <>
            {booking.cabin.name} still has a guest. Check them out first.{" "}
            <Link to={`/p/${propertyId}`} className={textLinkClass}>
              Go to Today
            </Link>
          </>,
        );
        return;
      case "TOO_EARLY":
        setError(`This stay begins on ${formatDate(booking.check_in)}.`);
        return;
      case "STAY_ENDED":
        setError(`This stay ended on ${formatDate(booking.check_out)}.`);
        return;
      case "INVALID_STATUS":
      case "BOOKING_NOT_FOUND":
        // The page then says what the booking is now.
        onBookingChanged();
        return;
      default:
        setError(errorMessage(e));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <DetailList>
        <Detail label="Guest">{booking.guest.name}</Detail>
        <Detail label="Cabin">{booking.cabin.name}</Detail>
        <Detail label="Dates">
          {formatDate(booking.check_in)} – {formatDate(booking.check_out)}
        </Detail>
        <Detail label="Guests">{booking.num_guests}</Detail>
        {quote.total_with_breakfast === null && <Detail label="Breakfast">Included</Detail>}
        <Detail label="Total" strong>
          {formatMoney(total)}
        </Detail>
      </DetailList>

      {quote.breakfast_extra !== null && (
        <Checkbox
          checked={addBreakfast}
          disabled={busy}
          onChange={(checked) => {
            setAddBreakfast(checked);
            // Cleared, not only compared: ticking breakfast on and off again
            // must not bring an old payment tick back.
            setPaidAmount(null);
          }}
        >
          Add breakfast (+{formatMoney(quote.breakfast_extra)})
        </Checkbox>
      )}
      <PaymentTick
        checked={paid}
        disabled={busy || blocked}
        onChange={(checked) => setPaidAmount(checked ? total : null)}
      >
        The guest has paid <strong className="font-bold">{formatMoney(total)}</strong>
      </PaymentTick>

      {error !== null && (
        <p role="alert" className={errorBoxClass}>
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={!paid || busy || blocked}
        className={largePrimaryButtonClass}
      >
        {busy ? "Checking in…" : "Check in"}
      </button>
    </div>
  );
}

type TickProps = {
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
};

/** The one thing to do before Check in, so it is a large box. The whole box is the label. */
function PaymentTick({ checked, disabled, onChange, children }: TickProps) {
  return (
    <label
      className={`flex items-center gap-3 rounded-md border-2 p-4 text-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-forest has-disabled:opacity-50 ${
        checked ? "border-forest bg-arrivals" : "border-field bg-white hover:border-forest"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        // The box around it shows the focus.
        className="size-6 shrink-0 outline-none"
      />
      <span>{children}</span>
    </label>
  );
}

function Checkbox({ checked, disabled, onChange, children }: TickProps) {
  return (
    <label className="flex items-center gap-2 text-sm text-ink">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}
