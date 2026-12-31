import { useState } from "react";
import { Link } from "react-router";

import { useArchiveCabin, useRestoreCabin } from "../../api/cabins";
import { ApiError } from "../../api/client";
import type { Cabin } from "../../api/types";
import { rowButtonClass, rowDangerButtonClass } from "../../components/buttonStyles";
import { errorMessage } from "../../components/errorMessage";
import { textLinkClass } from "../../components/linkStyles";
import { errorBoxClass } from "../../components/messageStyles";
import { formatMoney } from "../../components/money";
import { SortableHeader } from "../../components/SortableHeader";
import { TableScroll } from "../../components/TableScroll";
import { DemoGone } from "../demo/DemoGone";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { CabinPhoto } from "./CabinPhoto";
import type { CabinListParams } from "./schemas";

type Sort = CabinListParams["sort"];

type CabinsTableProps = {
  cabins: Cabin[];
  sort: Sort;
  onSort: (sort: Sort) => void;
  onEdit: (cabin: Cabin) => void;
  /** True while the next page or filter loads: the old rows stay, dimmed. */
  stale: boolean;
};

export function CabinsTable({ cabins, sort, onSort, onEdit, stale }: CabinsTableProps) {
  const { propertyId } = usePropertyAccess();
  const canWrite = usePermission("cabin.write");
  const archive = useArchiveCabin(propertyId);
  const restore = useRestoreCabin(propertyId);
  // The row whose Archive was clicked once and now asks for confirmation.
  const [confirmingArchive, setConfirmingArchive] = useState<number | null>(null);

  const actionError = archive.error ?? restore.error;

  return (
    <>
      {actionError !== null && (
        <p role="alert" className={`mb-4 ${errorBoxClass}`}>
          {errorMessage(actionError)}
          {actionError instanceof ApiError && actionError.status === 404 && (
            <>
              . <DemoGone what="cabin" />
            </>
          )}
          {/* Refused while the cabin has open bookings: show them, to cancel. */}
          {actionError instanceof ApiError &&
            actionError.code === "CABIN_HAS_BOOKINGS" &&
            archive.variables !== undefined && (
              <>
                {" "}
                <Link
                  to={`/p/${propertyId}/bookings?cabin_id=${archive.variables}`}
                  className={textLinkClass}
                >
                  See its bookings
                </Link>
              </>
            )}
        </p>
      )}
      <TableScroll>
        <table
          aria-busy={stale}
          className={`w-full text-left text-sm ${stale ? "opacity-60" : ""}`}
        >
          <thead className="border-b border-forest text-muted">
            <tr>
              <th className="py-2">
                <span className="sr-only">Photo</span>
              </th>
              <SortableHeader label="Name" column="name" sort={sort} onSort={onSort} />
              <SortableHeader
                label="Price"
                column="price"
                sort={sort}
                onSort={onSort}
                title="Sorted by what the guest pays: price minus discount"
                alignRight
              />
              <th className="py-2 text-right font-medium">Discount</th>
              <SortableHeader
                label="Capacity"
                column="capacity"
                sort={sort}
                onSort={onSort}
                alignRight
              />
              <th className="py-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {cabins.map((cabin) => {
              const archived = cabin.archived_at !== null;
              const archiving = archive.isPending && archive.variables === cabin.id;
              const restoring = restore.isPending && restore.variables === cabin.id;
              return (
                <tr key={cabin.id} className={archived ? "text-muted" : undefined}>
                  <td className="py-2">
                    <CabinPhoto id={cabin.id} url={cabin.image_url} name={cabin.name} />
                  </td>
                  <td className="py-2">
                    {cabin.name}
                    {archived && <span className="ml-2 text-xs">(archived)</span>}
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {formatMoney(cabin.regular_price)}
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {Number(cabin.discount) > 0 ? formatMoney(cabin.discount) : "—"}
                  </td>
                  <td className="py-2 text-right tabular-nums">{cabin.max_capacity}</td>
                  <td className="py-2 text-right">
                    {canWrite && (
                      <span className="inline-flex gap-2">
                        {archived ? (
                          <button
                            type="button"
                            disabled={restoring}
                            onClick={() => restore.mutate(cabin.id)}
                            className={rowButtonClass}
                          >
                            {restoring ? "Restoring…" : "Restore"}{" "}
                            <span className="sr-only">{cabin.name}</span>
                          </button>
                        ) : confirmingArchive === cabin.id ? (
                          <>
                            <button
                              type="button"
                              disabled={archiving}
                              onClick={() =>
                                archive.mutate(cabin.id, {
                                  onSettled: () => setConfirmingArchive(null),
                                })
                              }
                              className={rowDangerButtonClass}
                            >
                              {archiving ? "Archiving…" : `Confirm archive ${cabin.name}`}
                            </button>
                            <button
                              type="button"
                              disabled={archiving}
                              onClick={() => setConfirmingArchive(null)}
                              className={rowButtonClass}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onEdit(cabin)}
                              className={rowButtonClass}
                            >
                              Edit <span className="sr-only">{cabin.name}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmingArchive(cabin.id)}
                              className={rowButtonClass}
                            >
                              Archive <span className="sr-only">{cabin.name}</span>
                            </button>
                          </>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </>
  );
}
