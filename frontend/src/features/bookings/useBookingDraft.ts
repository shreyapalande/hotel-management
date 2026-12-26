import { useListParams } from "../../hooks/useListParams";
import type { BookingDraft } from "./bookingDraft";
import { bookingDraftSchema } from "./schemas";

/**
 * What decides whether a cabin is free and big enough. Not has_breakfast: it
 * only changes the price, which the next availability answer brings.
 */
const STAY_FIELDS = ["check_in", "check_out", "num_guests"] as const;

/**
 * The booking draft in the URL, so refresh, Back and a shared link keep it.
 *
 * Changing the dates or the guest count clears cabin_id: that cabin may no
 * longer be free or big enough. Breakfast and the guest are kept. Call
 * setDraft once per user action, with every change in it (see useListParams).
 *
 * useListParams drops "page" on every change; it never writes page=1, and
 * the draft has no page, so the URL stays clean.
 */
export function useBookingDraft() {
  const [draft, setParams] = useListParams(bookingDraftSchema);

  function setDraft(
    changes: Partial<BookingDraft>,
    options?: { replace?: boolean; state?: unknown },
  ) {
    const stayChanged = STAY_FIELDS.some((key) => key in changes && changes[key] !== draft[key]);
    const next =
      stayChanged && !("cabin_id" in changes) ? { ...changes, cabin_id: undefined } : changes;
    setParams(next, options);
  }

  return [draft, setDraft] as const;
}
