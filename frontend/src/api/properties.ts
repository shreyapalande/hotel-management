import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch, jsonRequest } from "./client";
import type {
  Property,
  PropertyAccess,
  PropertyCreate,
  PropertyListItem,
  PropertySettingsUpdate,
} from "./types";

/**
 * Everything inside a property sits under ["properties", id], so its members,
 * invitations and /me can never be mixed up with another property's, and one
 * prefix reaches them all.
 */
export const propertyKeys = {
  all: ["properties"] as const,
  list: () => [...propertyKeys.all, "list"] as const,
  detail: (id: number) => [...propertyKeys.all, id] as const,
  access: (id: number) => [...propertyKeys.detail(id), "me"] as const,
  /** The Today page's lists (useToday in ./bookings). Here because settings refresh it too. */
  today: (id: number) => [...propertyKeys.detail(id), "today"] as const,
};

export function propertyPath(id: number) {
  return `/api/v1/properties/${id}` as const;
}

/** Your properties, each with your role there. */
export function useProperties() {
  return useQuery({
    queryKey: propertyKeys.list(),
    queryFn: () => apiFetch<PropertyListItem[]>("/api/v1/properties"),
  });
}

export function useProperty(id: number) {
  return useQuery({
    queryKey: propertyKeys.detail(id),
    queryFn: () => apiFetch<Property>(propertyPath(id)),
  });
}

/** Your role at this property, its permissions, and the roles you may grant. */
export function useMyAccess(id: number) {
  return useQuery({
    queryKey: propertyKeys.access(id),
    queryFn: () => apiFetch<PropertyAccess>(`${propertyPath(id)}/me`),
  });
}

export function useCreateProperty() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PropertyCreate) =>
      apiFetch<Property>("/api/v1/properties", jsonRequest("POST", input)),
    onSuccess: (property) => {
      queryClient.setQueryData(propertyKeys.detail(property.id), property);
      // Returned, so the mutation waits: the list is fresh when the page moves on.
      return queryClient.invalidateQueries({ queryKey: propertyKeys.list() });
    },
  });
}

/**
 * Refreshes only what settings change. Never invalidate propertyKeys.detail(id)
 * here: every query of the hotel sits under it, so all would reload. Bookings
 * keep their copied prices, and availability is never cached (gcTime 0).
 *
 * Step 7b: don't cache the check-in preview (staleTime 0, gcTime 0, like
 * availability): it depends on breakfast_price.
 */
export function useUpdatePropertySettings(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PropertySettingsUpdate) =>
      apiFetch<Property>(propertyPath(id), jsonRequest("PATCH", input)),
    onSuccess: (property) => {
      // The response is the whole updated property: no refetch needed.
      queryClient.setQueryData(propertyKeys.detail(id), property);
      return Promise.all([
        // The name: the page title and the switcher read it from the list.
        queryClient.invalidateQueries({ queryKey: propertyKeys.list() }),
        // The timezone: a new one can change the hotel's date.
        queryClient.invalidateQueries({ queryKey: propertyKeys.today(id) }),
      ]);
    },
  });
}
