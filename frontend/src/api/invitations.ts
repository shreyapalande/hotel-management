import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch, jsonRequest } from "./client";
import { propertyKeys, propertyPath } from "./properties";
import type {
  Invitation,
  InvitationAccept,
  InvitationCreate,
  InvitationCreated,
  InvitationPreview,
} from "./types";

export const invitationKeys = {
  list: (propertyId: number) => [...propertyKeys.detail(propertyId), "invitations"] as const,
  // The token is in the key: it stays in memory only (never in storage or a
  // URL), and the query is dropped with everything else when the session ends.
  preview: (token: string) => ["invitation-preview", token] as const,
};

function invitationsPath(propertyId: number) {
  return `${propertyPath(propertyId)}/invitations` as const;
}

/** Open invitations: not accepted, revoked or expired. */
export function useInvitations(propertyId: number) {
  return useQuery({
    queryKey: invitationKeys.list(propertyId),
    queryFn: () => apiFetch<Invitation[]>(invitationsPath(propertyId)),
  });
}

/** The result's `token` is shown once, as the link to send; it can't be fetched again. */
export function useCreateInvitation(propertyId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: InvitationCreate) =>
      apiFetch<InvitationCreated>(invitationsPath(propertyId), jsonRequest("POST", input)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: invitationKeys.list(propertyId) }),
  });
}

export function useRevokeInvitation(propertyId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: number) =>
      apiFetch<undefined>(`${invitationsPath(propertyId)}/${invitationId}`, {
        method: "DELETE",
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: invitationKeys.list(propertyId) }),
  });
}

/**
 * "Join X as Y" for the token from the link. A POST, because the token goes
 * in the body, but it only reads, so it's a query: no effect to fire it.
 * Pass null while there's no token yet; nothing is fetched then.
 */
export function useInvitationPreview(token: string | null) {
  return useQuery({
    queryKey: invitationKeys.preview(token ?? ""),
    queryFn: () =>
      apiFetch<InvitationPreview>("/api/v1/invitations/preview", jsonRequest("POST", { token })),
    enabled: token !== null,
    // Never refetch while the page is open: after Accept, a refetch would
    // answer 409 "already used" and flash that before the page moves on.
    staleTime: Infinity,
    refetchOnWindowFocus: false, // implied by Infinity; explicit on purpose
    // Drop the query, and the token in its key, as soon as the page unmounts.
    gcTime: 0,
    // retry stays the app default: no retry on 4xx (expired shows at once),
    // up to 3 on 5xx/network, which rides out a backend cold start.
  });
}

export function useAcceptInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) =>
      apiFetch<InvitationAccept>("/api/v1/invitations/accept", jsonRequest("POST", { token })),
    // The preview query is left alone: removing it while the page still shows
    // it would make the page refetch it (409, a flash of "already used").
    // Its gcTime: 0 drops it once the page has moved on.
    onSuccess: () =>
      // The new property must be in the list before the page moves to it.
      queryClient.invalidateQueries({ queryKey: propertyKeys.list() }),
  });
}
