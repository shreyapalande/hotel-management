import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { availabilityKeys, useCreateBooking } from "../../api/bookings";
import type { AvailabilityQuery } from "../../api/types";
import { formatDate, nightsBetween } from "../../components/dates";
import { EmptyState } from "../../components/EmptyState";
import { pageTitleClass } from "../../components/headingStyles";
import { BackIcon } from "../../components/icons";
import { textLinkClass } from "../../components/linkStyles";
import { errorBoxClass, noticeBoxClass } from "../../components/messageStyles";
import { DemoGone } from "../demo/DemoGone";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { currentStep, sameStay, type BookingDraft, type BookingStep } from "./bookingDraft";
import { CabinStep } from "./CabinStep";
import { ConfirmStep, type SendBack, type Whereabouts } from "./ConfirmStep";
import { DatesStep, type DatesValues } from "./DatesStep";
import { GuestStep } from "./GuestStep";
import { readHistoryState } from "./historyState";
import { useBookingDraft } from "./useBookingDraft";

const STEPS: { step: BookingStep; label: string }[] = [
  { step: "dates", label: "Dates" },
  { step: "cabin", label: "Cabin" },
  { step: "guest", label: "Guest" },
  { step: "confirm", label: "Confirm" },
];

/**
 * /p/:pid/bookings/new. The URL alone decides the step (currentStep), so
 * refresh and shared links keep it. Each "next" is one new history entry, so
 * Back goes one step back. History state (never the URL) carries a notice
 * ("Birch was just booked") and the dates form's values for Back.
 */
export function NewBookingPage() {
  const canCreate = usePermission("booking.create");
  if (!canCreate) {
    // The address typed by hand: say so now, not with a 403 at the very end.
    return (
      <EmptyState title="You can't create bookings">
        <p>Your role at this property can view bookings but not make them.</p>
      </EmptyState>
    );
  }
  return <BookingWizard />;
}

function BookingWizard() {
  const { propertyId } = usePropertyAccess();
  const [draft, setDraft] = useBookingDraft();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notice, gone, prefill } = readHistoryState(location.state);
  const step = currentStep(draft);

  // Here, not in the Confirm step: a save goes on when the browser's Back
  // leaves that step, and its answer must still end up somewhere.
  const create = useCreateBooking(propertyId);
  const [problem, setProblem] = useState<{ entry: string; message: string } | null>(null);
  if (problem !== null && problem.entry !== location.key) {
    // Only for the history entry it was shown on: Back and Forward don't bring it back.
    setProblem(null);
  }
  // The history entry on screen now, for an answer that arrives later. Null once this page is left.
  const entryNow = useRef<string | null>(null);
  useLayoutEffect(() => {
    entryNow.current = location.key;
    return () => {
      entryNow.current = null;
    };
  }, [location.key]);

  /** Called when a save starts; the function it returns says where the user is by then. */
  function trackUser(): () => Whereabouts {
    const startedOn = location.key;
    return () => {
      if (entryNow.current === null) return "left";
      return entryNow.current === startedOn ? "confirm" : "another step";
    };
  }

  function showProblem(message: string | null) {
    const entry = entryNow.current;
    setProblem(message === null || entry === null ? null : { entry, message });
  }

  function submitDates(values: DatesValues) {
    // After Change, the URL has no dates: compare with the stay the form
    // opened with. The same stay keeps the cabin (breakfast is price only);
    // any other clears it. No prefill (a fresh start): nothing to keep.
    const keepCabin = prefill !== undefined && sameStay(values, prefill);
    // Keep the typed values in the entry we are leaving, so Back to it
    // refills the form (its URL has no dates: that's why it's the dates step).
    void navigate(
      { pathname: location.pathname, search: location.search },
      { replace: true, state: { prefill: values } },
    );
    setDraft({ ...values, cabin_id: keepCabin ? draft.cabin_id : undefined });
  }

  /**
   * A new entry without the dates (so the dates step shows), refilled from
   * state. The cabin stays in the URL until submit shows the stay changed.
   */
  function changeDates() {
    setDraft(
      // cabin_id given explicitly: setDraft would clear it for the removed dates.
      { check_in: undefined, check_out: undefined, cabin_id: draft.cabin_id },
      {
        state: {
          prefill: {
            check_in: draft.check_in,
            check_out: draft.check_out,
            num_guests: draft.num_guests,
            has_breakfast: draft.has_breakfast,
          },
        },
      },
    );
  }

  /**
   * Back and the finished steps. Never navigate(-1): someone who opened a shared
   * link would leave the app. Each one drops only its own choice from the draft
   * and is a new history entry.
   */
  function goTo(to: BookingStep) {
    if (to === "dates") {
      changeDates();
    } else {
      setDraft(to === "cabin" ? { cabin_id: undefined } : { guest_id: undefined });
    }
  }

  function sendBack({ step: to, notice: message, gone: missing }: SendBack) {
    if (to === "cabin") {
      // Drop the cached answer: the cabin list must reload without the cabin
      // that was just taken, not show it for a moment while refetching.
      queryClient.removeQueries({ queryKey: availabilityKeys.all(propertyId) });
    }
    // replace: Back shouldn't return to the confirm step that failed.
    setDraft(to === "cabin" ? { cabin_id: undefined } : { guest_id: undefined }, {
      replace: true,
      state: { notice: message, gone: missing },
    });
  }

  return (
    <section aria-labelledby="new-booking-title" className="flex flex-col gap-6">
      <div className="flex flex-col items-start gap-1">
        <BackButton current={step} disabled={create.isPending} onGoTo={goTo} />
        <h2 id="new-booking-title" className={pageTitleClass}>
          New booking
        </h2>
      </div>
      {/* Disabled while saving: going back then could book twice. */}
      <StepBar current={step} disabled={create.isPending} onGoTo={goTo} />
      {step !== "dates" && (
        <DraftSummary draft={draft} disabled={create.isPending} onChangeDates={changeDates} />
      )}
      {problem !== null && (
        <p role="alert" className={errorBoxClass}>
          {problem.message}
        </p>
      )}
      {notice !== undefined && step !== "dates" && step !== "confirm" && (
        <p role="alert" className={noticeBoxClass}>
          {notice} {gone !== undefined && <DemoGone what={gone} />}
        </p>
      )}

      {step === "dates" && (
        <DatesStep
          // A new entry (Back, Change dates) starts the form from its own values.
          key={location.key}
          initial={prefill ?? draft}
          onSubmit={submitDates}
        />
      )}
      {step === "cabin" && (
        <CabinStep
          query={toQuery(draft)}
          onChoose={(cabin_id) => setDraft({ cabin_id })}
          onChangeDates={changeDates}
        />
      )}
      {step === "guest" && <GuestStep onChoose={(guest_id) => setDraft({ guest_id })} />}
      {step === "confirm" && (
        <ConfirmStep
          query={toQuery(draft)}
          // currentStep only says "confirm" when both are set.
          cabinId={draft.cabin_id!}
          guestId={draft.guest_id!}
          create={create}
          trackUser={trackUser}
          onProblem={showProblem}
          onSendBack={sendBack}
          // replace: Back from the booking doesn't return to Confirm.
          onBooked={(booking) =>
            void navigate(`/p/${propertyId}/bookings/${booking.id}`, { replace: true })
          }
        />
      )}
    </section>
  );
}

/** Only called past the dates step, where both dates are set. */
function toQuery(draft: BookingDraft): AvailabilityQuery {
  return {
    check_in: draft.check_in!,
    check_out: draft.check_out!,
    num_guests: draft.num_guests,
    has_breakfast: draft.has_breakfast,
  };
}

const BACK_LABELS: Record<Exclude<BookingStep, "dates">, { to: BookingStep; label: string }> = {
  cabin: { to: "dates", label: "Back to dates" },
  guest: { to: "cabin", label: "Back to cabins" },
  confirm: { to: "guest", label: "Back to guests" },
};

type StepNavProps = {
  current: BookingStep;
  disabled: boolean;
  onGoTo: (step: BookingStep) => void;
};

function BackButton({ current, disabled, onGoTo }: StepNavProps) {
  const { propertyId } = usePropertyAccess();
  const className = `inline-flex min-h-11 items-center gap-1.5 text-sm disabled:opacity-50 ${textLinkClass}`;

  if (current === "dates") {
    return (
      <Link to={`/p/${propertyId}/bookings`} className={className}>
        <BackIcon />
        Back to bookings
      </Link>
    );
  }
  const { to, label } = BACK_LABELS[current];
  return (
    <button type="button" disabled={disabled} onClick={() => onGoTo(to)} className={className}>
      <BackIcon />
      {label}
    </button>
  );
}

/** The finished steps are buttons back to them; the rest is plain text. */
function StepBar({ current, disabled, onGoTo }: StepNavProps) {
  const index = STEPS.findIndex((s) => s.step === current);
  return (
    <ol className="grid grid-cols-4 gap-2 text-sm sm:gap-4">
      {STEPS.map(({ step, label }, i) => (
        <li
          key={step}
          aria-current={step === current ? "step" : undefined}
          className={`border-t-2 pt-2 ${
            step === current
              ? "border-ember font-medium"
              : i < index
                ? "border-forest"
                : "border-line text-muted"
          }`}
        >
          {i < index ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onGoTo(step)}
              className="flex min-h-9 w-full items-start text-left underline decoration-field decoration-1 underline-offset-2 hover:decoration-ember disabled:opacity-50"
            >
              {i + 1}. {label}
            </button>
          ) : (
            <>
              {i + 1}. {label}
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

function DraftSummary({
  draft,
  disabled,
  onChangeDates,
}: {
  draft: BookingDraft;
  disabled: boolean;
  onChangeDates: () => void;
}) {
  const nights = nightsBetween(draft.check_in!, draft.check_out!);
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-sm text-ink">
      <span>
        {formatDate(draft.check_in!)} – {formatDate(draft.check_out!)} ·{" "}
        {nights === 1 ? "1 night" : `${nights} nights`} ·{" "}
        {draft.num_guests === 1 ? "1 guest" : `${draft.num_guests} guests`}
        {draft.has_breakfast && " · breakfast"}
      </span>
      <button
        type="button"
        disabled={disabled}
        onClick={onChangeDates}
        className={`${textLinkClass} disabled:opacity-50`}
      >
        Change
      </button>
    </p>
  );
}
