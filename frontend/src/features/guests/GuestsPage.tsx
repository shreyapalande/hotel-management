import { useState } from "react";

import { useGuests } from "../../api/guests";
import { buttonClass, primaryButtonClass } from "../../components/buttonStyles";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { pageTitleClass } from "../../components/headingStyles";
import { PlusIcon } from "../../components/icons";
import { Loading } from "../../components/Loading";
import { lastPage } from "../../components/paging";
import { Pagination } from "../../components/Pagination";
import { useListParams } from "../../hooks/useListParams";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { GuestFormDialog } from "./GuestFormDialog";
import { GuestSearch } from "./GuestSearch";
import { GuestsTable } from "./GuestsTable";
import { guestListSchema } from "./schemas";

export function GuestsPage() {
  const { propertyId } = usePropertyAccess();
  const canWrite = usePermission("guest.write");
  const [params, setParams] = useListParams(guestListSchema);
  const guests = useGuests(propertyId, params);
  // Only for creating: editing happens on the guest's own page.
  const [creating, setCreating] = useState(false);
  // "?q=" parses to "": no search.
  const searching = params.q !== undefined && params.q !== "";

  const newGuestButton = canWrite && (
    <button type="button" onClick={() => setCreating(true)} className={primaryButtonClass}>
      <PlusIcon />
      New guest
    </button>
  );

  return (
    <section aria-labelledby="guests-title">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <h2 id="guests-title" className={pageTitleClass}>
          Guests
        </h2>
        {newGuestButton}
      </div>

      <div className="mb-4">
        {/* replace: typing doesn't add history entries, so Back leaves the page.
            setParams also goes back to page 1. */}
        <GuestSearch q={params.q} onSearch={(q) => setParams({ q }, { replace: true })} />
      </div>

      {guests.isPending ? (
        <Loading label="Loading guests…" />
      ) : guests.isError ? (
        <ErrorState error={guests.error} onRetry={() => void guests.refetch()} />
      ) : guests.data.total === 0 ? (
        searching ? (
          <EmptyState title={`No guests match “${params.q}”`}>
            <button
              type="button"
              onClick={() => setParams({ q: undefined })}
              className={buttonClass}
            >
              Clear search
            </button>
          </EmptyState>
        ) : (
          <EmptyState title="No guests yet">{newGuestButton}</EmptyState>
        )
      ) : guests.data.items.length === 0 ? (
        // Past the end, e.g. an old link to a page that no longer exists.
        <EmptyState title="This page is empty">
          <button
            type="button"
            onClick={() => setParams({ page: lastPage(guests.data.total, guests.data.page_size) })}
            className={buttonClass}
          >
            Go to page {lastPage(guests.data.total, guests.data.page_size)}
          </button>
        </EmptyState>
      ) : (
        <>
          <GuestsTable
            guests={guests.data.items}
            sort={params.sort}
            onSort={(sort) => setParams({ sort })}
            stale={guests.isPlaceholderData}
          />
          <Pagination
            page={guests.data.page}
            pageSize={guests.data.page_size}
            total={guests.data.total}
            onPageChange={(page) => setParams({ page })}
          />
        </>
      )}

      {creating && <GuestFormDialog guest={null} onClose={() => setCreating(false)} />}
    </section>
  );
}
