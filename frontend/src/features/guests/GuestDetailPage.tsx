import { useState } from "react";
import { Link, useParams } from "react-router";

import { ApiError } from "../../api/client";
import { useGuest } from "../../api/guests";
import { buttonClass } from "../../components/buttonStyles";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { formatTimestamp } from "../../components/formatTimestamp";
import { pageTitleClass } from "../../components/headingStyles";
import { textLinkClass } from "../../components/linkStyles";
import { Loading } from "../../components/Loading";
import { GuestBookings } from "../bookings/GuestBookings";
import { DemoGone } from "../demo/DemoGone";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { GuestFormDialog } from "./GuestFormDialog";

/** /p/:pid/guests/:guestId. Only a whole number above 0 is asked for. */
export function GuestDetailPage() {
  const { guestId } = useParams();
  const id = Number(guestId);
  if (!Number.isSafeInteger(id) || id < 1) {
    return <GuestNotFound />;
  }
  // key: another guest starts fresh (no open form from the last one).
  return <GuestDetail key={id} guestId={id} />;
}

function GuestDetail({ guestId }: { guestId: number }) {
  const { propertyId } = usePropertyAccess();
  const canWrite = usePermission("guest.write");
  const guest = useGuest(propertyId, guestId);
  const [editing, setEditing] = useState(false);

  if (guest.isPending) {
    return <Loading label="Loading guest…" />;
  }
  if (guest.isError) {
    // 404 covers a guest of another property too: the backend doesn't say which.
    if (guest.error instanceof ApiError && guest.error.status === 404) {
      return <GuestNotFound />;
    }
    return <ErrorState error={guest.error} onRetry={() => void guest.refetch()} />;
  }

  const { data } = guest;
  return (
    <section aria-labelledby="guest-title">
      <BackLink />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <h2 id="guest-title" className={pageTitleClass}>
          {data.full_name}
        </h2>
        {canWrite && (
          <button type="button" onClick={() => setEditing(true)} className={buttonClass}>
            Edit
          </button>
        )}
      </div>

      <dl className="grid max-w-xl grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
        <Detail label="Email" value={data.email} />
        <Detail label="Phone" value={data.phone} />
        <Detail label="Nationality" value={data.nationality} />
        <Detail label="Notes" value={data.notes} />
        <Detail label="Added" value={formatTimestamp(data.created_at)} />
      </dl>

      <GuestBookings guestId={data.id} />

      {editing && <GuestFormDialog key={data.id} guest={data} onClose={() => setEditing(false)} />}
    </section>
  );
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <>
      <dt className="font-medium text-muted">{label}</dt>
      {/* pre-line: notes keep their line breaks. */}
      <dd className="whitespace-pre-line text-ink">{value ?? "—"}</dd>
    </>
  );
}

function GuestNotFound() {
  return (
    <EmptyState title="Guest not found">
      <DemoGone what="guest" />
      <BackLink />
    </EmptyState>
  );
}

/** The plain list: Back in the browser is what returns to a search. */
function BackLink() {
  const { propertyId } = usePropertyAccess();
  return (
    <Link to={`/p/${propertyId}/guests`} className={`mb-4 inline-block text-sm ${textLinkClass}`}>
      ← Guests
    </Link>
  );
}
