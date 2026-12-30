import { Link } from "react-router";

import { useAvailability } from "../../api/bookings";
import { useCabins } from "../../api/cabins";
import { ApiError } from "../../api/client";
import type { AvailabilityQuery } from "../../api/types";
import { buttonClass } from "../../components/buttonStyles";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { textLinkClass } from "../../components/linkStyles";
import { Loading } from "../../components/Loading";
import { errorBoxClass } from "../../components/messageStyles";
import { formatMoney } from "../../components/money";
import { CabinPhoto } from "../cabins/CabinPhoto";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";

type CabinStepProps = {
  query: AvailabilityQuery;
  onChoose: (cabinId: number) => void;
  onChangeDates: () => void;
};

/** Free cabins for the dates, each with the server's total. No sums here. */
export function CabinStep({ query, onChoose, onChangeDates }: CabinStepProps) {
  const { propertyId } = usePropertyAccess();
  const available = useAvailability(propertyId, query);

  if (available.isPending) {
    return <Loading label="Finding free cabins…" />;
  }
  if (available.isError) {
    // A 422 is about the stay (check-in in the past, too many nights or guests):
    // the server's message says what to change.
    if (available.error instanceof ApiError && available.error.status === 422) {
      return (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className={errorBoxClass}>{available.error.message}</p>
          <button type="button" onClick={onChangeDates} className={buttonClass}>
            Change dates
          </button>
        </div>
      );
    }
    return <ErrorState error={available.error} onRetry={() => void available.refetch()} />;
  }
  if (available.data.length === 0) {
    return <NoFreeCabins onChangeDates={onChangeDates} />;
  }

  return (
    // As many columns of 270px as fit. min(100%, ...): one narrower column on a very small screen.
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-x-6 gap-y-8">
      {available.data.map(({ cabin, nights, extras_price, total_price }) => (
        <li key={cabin.id} className="flex flex-col gap-3">
          <CabinPhoto id={cabin.id} url={cabin.image_url} name={cabin.name} size="large" />
          {/* flex-1: the Choose buttons of one row line up, however long the names. */}
          <div className="flex flex-1 flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3 font-serif text-xl font-medium">
              <p className="min-w-0 wrap-anywhere">{cabin.name}</p>
              <p className="shrink-0">{formatMoney(total_price)}</p>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3 text-sm text-muted">
              <p>Sleeps up to {cabin.max_capacity}</p>
              <p>
                {nights === 1 ? "1 night" : `${nights} nights`}
                {Number(extras_price) > 0 && ", breakfast included"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onChoose(cabin.id)}
            aria-label={`Choose ${cabin.name}`}
            className={`${buttonClass} w-full`}
          >
            Choose
          </button>
        </li>
      ))}
    </ul>
  );
}

/** "None free" and "none at all" need different next steps. */
function NoFreeCabins({ onChangeDates }: { onChangeDates: () => void }) {
  const { propertyId } = usePropertyAccess();
  const canEditCabins = usePermission("cabin.write");
  // Mounted only when nothing is free: one tiny request for the count.
  const cabins = useCabins(propertyId, { status: "active", page_size: 1 });

  if (cabins.isPending) {
    return <Loading />;
  }
  if (!cabins.isError && cabins.data.total === 0) {
    return (
      <EmptyState title="This property has no cabins yet">
        {canEditCabins && (
          <Link to={`/p/${propertyId}/cabins`} className={textLinkClass}>
            Add a cabin
          </Link>
        )}
      </EmptyState>
    );
  }
  return (
    <EmptyState title="No cabins are free for these dates">
      <p>Try other dates or fewer guests.</p>
      <button type="button" onClick={onChangeDates} className={buttonClass}>
        Change dates
      </button>
    </EmptyState>
  );
}
