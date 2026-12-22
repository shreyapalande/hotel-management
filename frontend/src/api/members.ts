import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch, jsonRequest } from "./client";
import { propertyKeys, propertyPath } from "./properties";
import type { Member, MemberRoleUpdate, Role } from "./types";

export const memberKeys = {
  list: (propertyId: number) => [...propertyKeys.detail(propertyId), "members"] as const,
};

function membersPath(propertyId: number) {
  return `${propertyPath(propertyId)}/members` as const;
}

/** Everyone at the property, highest role first. */
export function useMembers(propertyId: number) {
  return useQuery({
    queryKey: memberKeys.list(propertyId),
    queryFn: () => apiFetch<Member[]>(membersPath(propertyId)),
  });
}

export function useChangeMemberRole(propertyId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: number; role: Role }) =>
      apiFetch<Member>(
        `${membersPath(propertyId)}/${userId}`,
        jsonRequest("PATCH", { role } satisfies MemberRoleUpdate),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: memberKeys.list(propertyId) }),
  });
}

export function useRemoveMember(propertyId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: number) =>
      apiFetch<undefined>(`${membersPath(propertyId)}/${userId}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: memberKeys.list(propertyId) }),
  });
}
