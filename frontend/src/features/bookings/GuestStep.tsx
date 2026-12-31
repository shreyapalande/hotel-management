import { useState } from "react";

import { useGuests } from "../../api/guests";
import { buttonClass, primaryButtonClass, rowButtonClass } from "../../components/buttonStyles";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { PlusIcon } from "../../components/icons";
import { Loading } from "../../components/Loading";
import { GuestFormDialog } from "../guests/GuestFormDialog";
import { GuestSearch } from "../guests/GuestSearch";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";

const RESULTS = 10;

/**
 * Find a guest or create one with the week 4 form. The search text stays in
 * this step (not the URL): only the chosen guest's id goes into the draft.
 */
export function GuestStep({ onChoose }: { onChoose: (guestId: number) => void }) {
  const { propertyId } = usePropertyAccess();
  const canCreate = usePermission("guest.write");
  const [q, setQ] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const guests = useGuests(propertyId, { q, page: 1, page_size: RESULTS });
  const searching = q !== undefined && q !== "";

  const newGuestButton = canCreate && (
    <button type="button" onClick={() => setCreating(true)} className={primaryButtonClass}>
      <PlusIcon />
      New guest
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <GuestSearch q={q} onSearch={setQ} />
        {newGuestButton}
      </div>

      {guests.isPending ? (
        <Loading label="Loading guests…" />
      ) : guests.isError ? (
        <ErrorState error={guests.error} onRetry={() => void guests.refetch()} />
      ) : guests.data.items.length === 0 ? (
        searching ? (
          <EmptyState title={`No guests match “${q}”`}>
            <button type="button" onClick={() => setQ(undefined)} className={buttonClass}>
              Clear search
            </button>
          </EmptyState>
        ) : (
          <EmptyState title="No guests yet">{newGuestButton}</EmptyState>
        )
      ) : (
        <>
          <ul
            className={`flex flex-col divide-y divide-line ${guests.isPlaceholderData ? "opacity-60" : ""}`}
          >
            {guests.data.items.map((guest) => (
              <li key={guest.id} className="flex items-center gap-4 py-3">
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <p className="font-medium text-ink">{guest.full_name}</p>
                  <p className="text-sm text-muted">
                    {[guest.email, guest.phone].filter(Boolean).join(" · ") || "No contact details"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onChoose(guest.id)}
                  aria-label={`Choose ${guest.full_name}`}
                  className={rowButtonClass}
                >
                  Choose
                </button>
              </li>
            ))}
          </ul>
          {guests.data.total > RESULTS && (
            <p className="text-sm text-muted">
              Showing {RESULTS} of {guests.data.total}. Search to narrow it down.
            </p>
          )}
        </>
      )}

      {creating && (
        <GuestFormDialog
          guest={null}
          onClose={() => setCreating(false)}
          onCreated={(guest) => onChoose(guest.id)}
        />
      )}
    </div>
  );
}
