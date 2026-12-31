import type { ReactNode } from "react";
import { Link } from "react-router";

import { useBookings } from "../../api/bookings";
import { useCabin } from "../../api/cabins";
import { ApiError } from "../../api/client";
import { buttonClass, primaryButtonClass } from "../../components/buttonStyles";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { filterControlClass, filterLabelClass } from "../../components/fieldStyles";
import { pageTitleClass } from "../../components/headingStyles";
import { PlusIcon } from "../../components/icons";
import { Loading } from "../../components/Loading";
import { lastPage } from "../../components/paging";
import { Pagination } from "../../components/Pagination";
import { TextField } from "../../components/TextField";
import { useListParams } from "../../hooks/useListParams";
import { DemoGone } from "../demo/DemoGone";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { BookingsTable } from "./BookingsTable";
import { bookingListSchema, type BookingListParams } from "./schemas";
import { statusLabel } from "./statusLabels";

const STATUSES = ["unconfirmed", "checked_in", "checked_out", "cancelled"] as const;
const NO_FILTERS = {
  status: undefined,
  date_from: undefined,
  date_to: undefined,
  cabin_id: undefined,
} satisfies Partial<BookingListParams>;

export function BookingsPage() {
  const { propertyId } = usePropertyAccess();
  const canCreate = usePermission("booking.create");
  const [params, setParams] = useListParams(bookingListSchema);
  // "YYYY-MM-DD" strings compare correctly as text.
  const rangeInvalid =
    params.date_from !== undefined &&
    params.date_to !== undefined &&
    params.date_to < params.date_from;

  const newBookingLink = canCreate && (
    <Link to={`/p/${propertyId}/bookings/new`} className={primaryButtonClass}>
      <PlusIcon />
      New booking
    </Link>
  );

  return (
    <section aria-labelledby="bookings-title">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <h2 id="bookings-title" className={pageTitleClass}>
          Bookings
        </h2>
        {newBookingLink}
      </div>

      <div className="mb-4 flex flex-wrap items-start gap-4 text-sm">
        <label className={filterLabelClass}>
          Status
          <select
            value={params.status ?? ""}
            onChange={(e) => {
              const status = bookingListSchema.shape.status.parse(e.target.value || undefined);
              setParams({ status });
            }}
            className={filterControlClass}
          >
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </label>
        <TextField
          label="From"
          type="date"
          value={params.date_from ?? ""}
          onChange={(e) => setParams({ date_from: e.target.value || undefined })}
        />
        <TextField
          label="To"
          type="date"
          value={params.date_to ?? ""}
          onChange={(e) => setParams({ date_to: e.target.value || undefined })}
          error={rangeInvalid ? "To can't be before From" : undefined}
        />
        {params.cabin_id !== undefined && (
          <CabinChip cabinId={params.cabin_id} onClear={() => setParams({ cabin_id: undefined })} />
        )}
      </div>
      <p className="mb-4 text-xs text-muted">
        From and To show every stay that touches those dates, including stays that began earlier.
      </p>

      {/* No request until the range is fixed: a list that ignored one of the
          dates would look like an answer to the question asked. */}
      {!rangeInvalid && (
        <BookingsList params={params} setParams={setParams} newBookingLink={newBookingLink} />
      )}
    </section>
  );
}

function BookingsList({
  params,
  setParams,
  newBookingLink,
}: {
  params: BookingListParams;
  setParams: (changes: Partial<BookingListParams>) => void;
  newBookingLink: ReactNode;
}) {
  const { propertyId } = usePropertyAccess();
  const bookings = useBookings(propertyId, params);
  const filtered =
    params.status !== undefined ||
    params.date_from !== undefined ||
    params.date_to !== undefined ||
    params.cabin_id !== undefined;

  if (bookings.isPending) {
    return <Loading label="Loading bookings…" />;
  }
  if (bookings.isError) {
    return <ErrorState error={bookings.error} onRetry={() => void bookings.refetch()} />;
  }
  const { items, total, page, page_size } = bookings.data;
  if (total === 0) {
    return filtered ? (
      <EmptyState title="No bookings match these filters">
        <button type="button" onClick={() => setParams(NO_FILTERS)} className={buttonClass}>
          Clear filters
        </button>
      </EmptyState>
    ) : (
      <EmptyState title="No bookings yet">{newBookingLink}</EmptyState>
    );
  }
  if (items.length === 0) {
    // Past the end, e.g. an old link to a page that no longer exists.
    return (
      <EmptyState title="This page is empty">
        <button
          type="button"
          onClick={() => setParams({ page: lastPage(total, page_size) })}
          className={buttonClass}
        >
          Go to page {lastPage(total, page_size)}
        </button>
      </EmptyState>
    );
  }
  return (
    <>
      <BookingsTable
        bookings={items}
        sort={params.sort}
        onSort={(sort) => setParams({ sort })}
        stale={bookings.isPlaceholderData}
      />
      <Pagination
        page={page}
        pageSize={page_size}
        total={total}
        onPageChange={(next) => setParams({ page: next })}
      />
    </>
  );
}

/**
 * The cabin filter. Loads the cabin itself, so the name shows even when no
 * booking matches; if that fails, "Cabin #5" still says what is filtered.
 */
function CabinChip({ cabinId, onClear }: { cabinId: number; onClear: () => void }) {
  const { propertyId } = usePropertyAccess();
  const cabin = useCabin(propertyId, cabinId);
  const name = cabin.data?.name ?? (cabin.isPending ? "…" : `Cabin #${cabinId}`);

  return (
    <>
      <span className="mt-6 inline-flex items-center gap-1 rounded-full border border-line bg-staying py-1 pr-1 pl-3 text-ink">
        Cabin: {name}
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear the cabin filter"
          className="rounded-full px-2 hover:bg-line"
        >
          ✕
        </button>
      </span>
      {cabin.error instanceof ApiError && cabin.error.status === 404 && (
        <div className="basis-full">
          <DemoGone what="cabin" />
        </div>
      )}
    </>
  );
}
