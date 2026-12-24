import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch, jsonRequest, toQueryString } from "./client";
import { propertyKeys, propertyPath } from "./properties";
import type { Guest, GuestCreate, GuestListQuery, GuestPage, GuestUpdate } from "./types";

export const guestKeys = {
  /** Every guest query of a property, lists and single guests alike. */
  all: (propertyId: number) => [...propertyKeys.detail(propertyId), "guests"] as const,
  list: (propertyId: number, params: GuestListQuery) =>
    [...guestKeys.all(propertyId), "list", params] as const,
  detail: (propertyId: number, guestId: number) =>
    [...guestKeys.all(propertyId), "detail", guestId] as const,
};

function guestsPath(propertyId: number) {
  return `${propertyPath(propertyId)}/guests` as const;
}

/**
 * One page of guests; q searches name, email and phone. keepPreviousData keeps
 * the table while the next search loads; PropertyLayout's <Outlet key> stops
 * it from showing another property's guests.
 */
export function useGuests(propertyId: number, params: GuestListQuery) {
  return useQuery({
    queryKey: guestKeys.list(propertyId, params),
    queryFn: () => apiFetch<GuestPage>(`${guestsPath(propertyId)}${toQueryString(params)}`),
    placeholderData: keepPreviousData,
  });
}

export function useGuest(propertyId: number, guestId: number) {
  return useQuery({
    queryKey: guestKeys.detail(propertyId, guestId),
    queryFn: () => apiFetch<Guest>(`${guestsPath(propertyId)}/${guestId}`),
  });
}

/** After any change, every list and the single guest are stale. */
function useInvalidateGuests(propertyId: number) {
  const queryClient = useQueryClient();
  // Returned, so the mutation waits: the data is fresh when a form closes.
  return () => queryClient.invalidateQueries({ queryKey: guestKeys.all(propertyId) });
}

export function useCreateGuest(propertyId: number) {
  const invalidate = useInvalidateGuests(propertyId);
  return useMutation({
    mutationFn: (input: GuestCreate) =>
      apiFetch<Guest>(guestsPath(propertyId), jsonRequest("POST", input)),
    onSuccess: invalidate,
  });
}

export function useUpdateGuest(propertyId: number) {
  const invalidate = useInvalidateGuests(propertyId);
  return useMutation({
    mutationFn: ({ guestId, changes }: { guestId: number; changes: GuestUpdate }) =>
      apiFetch<Guest>(`${guestsPath(propertyId)}/${guestId}`, jsonRequest("PATCH", changes)),
    onSuccess: invalidate,
  });
}
