import { Link } from "react-router";

import { useAvailability } from "../../api/bookings";
import { useCabins } from "../../api/cabins";
import { ApiError } from "../../api/client";
import type { AvailabilityQuery } from "../../api/types";
import { buttonClass, rowButtonClass } from "../../components/buttonStyles";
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
    <ul className="flex flex-col divide-y divide-line">
      {available.data.map(({ cabin, nights, extras_price, total_price }) => (
        <li key={cabin.id} className="flex items-center gap-4 py-3">
          <CabinPhoto url={cabin.image_url} name={cabin.name} />
          <div className="flex-1">
            <p className="font-medium text-ink">{cabin.name}</p>
            <p className="text-sm text-muted">Sleeps up to {cabin.max_capacity}</p>
          </div>
          <div className="text-right">
            <p className="font-medium text-ink">{formatMoney(total_price)}</p>
            <p className="text-sm text-muted">
              {nights === 1 ? "1 night" : `${nights} nights`}
              {Number(extras_price) > 0 && ", breakfast included"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChoose(cabin.id)}
            aria-label={`Choose ${cabin.name}`}
            className={rowButtonClass}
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
