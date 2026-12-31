import { Link } from "react-router";

import { useBookings } from "../../api/bookings";
import { buttonClass } from "../../components/buttonStyles";
import { ErrorState } from "../../components/ErrorState";
import { sectionTitleClass } from "../../components/headingStyles";
import { Loading } from "../../components/Loading";
import { lastPage } from "../../components/paging";
import { Pagination } from "../../components/Pagination";
import { useListParams } from "../../hooks/useListParams";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { BookingsTable } from "./BookingsTable";
import { guestBookingsSchema } from "./schemas";

/** The bookings section of a guest's page: GET /bookings?guest_id=, newest first. */
export function GuestBookings({ guestId }: { guestId: number }) {
  const { propertyId } = usePropertyAccess();
  const canCreate = usePermission("booking.create");
  const [{ page }, setParams] = useListParams(guestBookingsSchema);
  const bookings = useBookings(propertyId, { guest_id: guestId, page, sort: "-check_in" });

  return (
    <section aria-labelledby="guest-bookings-title" className="mt-10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <h3 id="guest-bookings-title" className={sectionTitleClass}>
          Bookings
        </h3>
        {canCreate && (
          // The draft keeps the guest: after dates and cabin, Confirm comes next.
          <Link to={`/p/${propertyId}/bookings/new?guest_id=${guestId}`} className={buttonClass}>
            New booking for this guest
          </Link>
        )}
      </div>

      {bookings.isPending ? (
        <Loading label="Loading bookings…" />
      ) : bookings.isError ? (
        <ErrorState error={bookings.error} onRetry={() => void bookings.refetch()} />
      ) : bookings.data.total === 0 ? (
        <p className="text-sm text-muted">No bookings yet.</p>
      ) : bookings.data.items.length === 0 ? (
        <button
          type="button"
          onClick={() =>
            setParams({ page: lastPage(bookings.data.total, bookings.data.page_size) })
          }
          className={buttonClass}
        >
          Go to page {lastPage(bookings.data.total, bookings.data.page_size)}
        </button>
      ) : (
        <>
          <BookingsTable
            bookings={bookings.data.items}
            showGuest={false}
            stale={bookings.isPlaceholderData}
          />
          <Pagination
            page={bookings.data.page}
            pageSize={bookings.data.page_size}
            total={bookings.data.total}
            onPageChange={(next) => setParams({ page: next })}
          />
        </>
      )}
    </section>
  );
}
