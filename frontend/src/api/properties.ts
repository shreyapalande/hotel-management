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

export function useUpdatePropertySettings(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PropertySettingsUpdate) =>
      apiFetch<Property>(propertyPath(id), jsonRequest("PATCH", input)),
    onSuccess: (property) => {
      // The response is the whole updated property: no refetch needed.
      queryClient.setQueryData(propertyKeys.detail(id), property);
    },
  });
}
