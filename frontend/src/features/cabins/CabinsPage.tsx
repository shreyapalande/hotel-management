import { useState } from "react";

import { useCabins } from "../../api/cabins";
import type { Cabin } from "../../api/types";
import { buttonClass, primaryButtonClass } from "../../components/buttonStyles";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { filterControlClass, filterLabelClass } from "../../components/fieldStyles";
import { pageTitleClass } from "../../components/headingStyles";
import { PlusIcon } from "../../components/icons";
import { Loading } from "../../components/Loading";
import { lastPage } from "../../components/paging";
import { Pagination } from "../../components/Pagination";
import { useListParams } from "../../hooks/useListParams";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { CabinFormDialog } from "./CabinFormDialog";
import { CabinsTable } from "./CabinsTable";
import { cabinListSchema } from "./schemas";

/** The open form: { cabin: null } creates, { cabin } edits. */
type FormState = { cabin: Cabin | null } | null;

export function CabinsPage() {
  const { propertyId } = usePropertyAccess();
  const canWrite = usePermission("cabin.write");
  const [params, setParams] = useListParams(cabinListSchema);
  const cabins = useCabins(propertyId, params);
  const [form, setForm] = useState<FormState>(null);

  const filtered = params.status !== "active" || params.has_discount !== undefined;
  const newCabinButton = canWrite && (
    <button type="button" onClick={() => setForm({ cabin: null })} className={primaryButtonClass}>
      <PlusIcon />
      New cabin
    </button>
  );

  return (
    <section aria-labelledby="cabins-title">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <h2 id="cabins-title" className={pageTitleClass}>
          Cabins
        </h2>
        {newCabinButton}
      </div>

      <div className="mb-4 flex flex-wrap gap-4">
        <label className={filterLabelClass}>
          Status
          <select
            value={params.status}
            onChange={(e) => {
              const status = cabinListSchema.shape.status.parse(e.target.value);
              setParams({ status });
            }}
            className={filterControlClass}
          >
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All</option>
          </select>
        </label>
        <label className={filterLabelClass}>
          Discount
          <select
            value={params.has_discount === undefined ? "" : String(params.has_discount)}
            onChange={(e) => {
              const value = e.target.value;
              setParams({ has_discount: value === "" ? undefined : value === "true" });
            }}
            className={filterControlClass}
          >
            <option value="">Any</option>
            <option value="true">Discounted</option>
            <option value="false">Not discounted</option>
          </select>
        </label>
      </div>

      {cabins.isPending ? (
        <Loading label="Loading cabins…" />
      ) : cabins.isError ? (
        <ErrorState error={cabins.error} onRetry={() => void cabins.refetch()} />
      ) : cabins.data.total === 0 ? (
        filtered ? (
          <EmptyState title="No cabins match these filters">
            <button
              type="button"
              onClick={() => setParams({ status: undefined, has_discount: undefined })}
              className={buttonClass}
            >
              Clear filters
            </button>
          </EmptyState>
        ) : (
          // "Active": there may be archived cabins, so not "No cabins yet".
          <EmptyState title="No active cabins">
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => setParams({ status: "archived" })}
                className={buttonClass}
              >
                Show archived
              </button>
              {newCabinButton}
            </div>
          </EmptyState>
        )
      ) : cabins.data.items.length === 0 ? (
        // Past the end, e.g. after archiving the last cabin on the last page.
        <EmptyState title="This page is empty">
          <button
            type="button"
            onClick={() => setParams({ page: lastPage(cabins.data.total, cabins.data.page_size) })}
            className={buttonClass}
          >
            Go to page {lastPage(cabins.data.total, cabins.data.page_size)}
          </button>
        </EmptyState>
      ) : (
        <>
          <CabinsTable
            cabins={cabins.data.items}
            sort={params.sort}
            onSort={(sort) => setParams({ sort })}
            onEdit={(cabin) => setForm({ cabin })}
            stale={cabins.isPlaceholderData}
          />
          <Pagination
            page={cabins.data.page}
            pageSize={cabins.data.page_size}
            total={cabins.data.total}
            onPageChange={(page) => setParams({ page })}
          />
        </>
      )}

      {form !== null && (
        // key: a fresh form for each cabin, never the previous one's values.
        <CabinFormDialog
          key={form.cabin?.id ?? "new"}
          cabin={form.cabin}
          onClose={() => setForm(null)}
        />
      )}
    </section>
  );
}
