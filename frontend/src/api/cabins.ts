import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch, jsonRequest, toQueryString } from "./client";
import { propertyKeys, propertyPath } from "./properties";
import type { Cabin, CabinCreate, CabinListQuery, CabinPage, CabinUpdate } from "./types";

export const cabinKeys = {
  /** Every cabin query of a property: what each mutation invalidates. */
  all: (propertyId: number) => [...propertyKeys.detail(propertyId), "cabins"] as const,
  list: (propertyId: number, params: CabinListQuery) =>
    [...cabinKeys.all(propertyId), "list", params] as const,
  detail: (propertyId: number, cabinId: number) =>
    [...cabinKeys.all(propertyId), "detail", cabinId] as const,
};

function cabinsPath(propertyId: number) {
  return `${propertyPath(propertyId)}/cabins` as const;
}

/**
 * One page of cabins. keepPreviousData: the table stays on screen while the
 * next page or filter loads. Across properties it doesn't: PropertyLayout's
 * <Outlet key={propertyId}> remounts the page, so no old hotel's rows show.
 */
export function useCabins(propertyId: number, params: CabinListQuery) {
  return useQuery({
    queryKey: cabinKeys.list(propertyId, params),
    queryFn: () => apiFetch<CabinPage>(`${cabinsPath(propertyId)}${toQueryString(params)}`),
    placeholderData: keepPreviousData,
  });
}

/** One cabin, archived ones included (old bookings still point at them). */
export function useCabin(propertyId: number, cabinId: number) {
  return useQuery({
    queryKey: cabinKeys.detail(propertyId, cabinId),
    queryFn: () => apiFetch<Cabin>(`${cabinsPath(propertyId)}/${cabinId}`),
  });
}

/** After any change, every page and filter of the list is stale. */
function useInvalidateCabins(propertyId: number) {
  const queryClient = useQueryClient();
  // Returned, so the mutation waits: the list is fresh when a modal closes.
  return () => queryClient.invalidateQueries({ queryKey: cabinKeys.all(propertyId) });
}

export function useCreateCabin(propertyId: number) {
  const invalidate = useInvalidateCabins(propertyId);
  return useMutation({
    mutationFn: (input: CabinCreate) =>
      apiFetch<Cabin>(cabinsPath(propertyId), jsonRequest("POST", input)),
    onSuccess: invalidate,
  });
}

export function useUpdateCabin(propertyId: number) {
  const invalidate = useInvalidateCabins(propertyId);
  return useMutation({
    mutationFn: ({ cabinId, changes }: { cabinId: number; changes: CabinUpdate }) =>
      apiFetch<Cabin>(`${cabinsPath(propertyId)}/${cabinId}`, jsonRequest("PATCH", changes)),
    onSuccess: invalidate,
  });
}

/** Archive, never delete: the backend keeps the cabin for old bookings. */
export function useArchiveCabin(propertyId: number) {
  const invalidate = useInvalidateCabins(propertyId);
  return useMutation({
    mutationFn: (cabinId: number) =>
      apiFetch<undefined>(`${cabinsPath(propertyId)}/${cabinId}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
}

export function useRestoreCabin(propertyId: number) {
  const invalidate = useInvalidateCabins(propertyId);
  return useMutation({
    mutationFn: (cabinId: number) =>
      apiFetch<Cabin>(`${cabinsPath(propertyId)}/${cabinId}/restore`, { method: "POST" }),
    onSuccess: invalidate,
  });
}
