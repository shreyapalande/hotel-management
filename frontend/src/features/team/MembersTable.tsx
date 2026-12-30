import { useState } from "react";

import { useChangeMemberRole, useMembers, useRemoveMember } from "../../api/members";
import type { Member, Role } from "../../api/types";
import { rowButtonClass, rowDangerButtonClass } from "../../components/buttonStyles";
import { ErrorState } from "../../components/ErrorState";
import { errorMessage } from "../../components/errorMessage";
import { Loading } from "../../components/Loading";
import { errorBoxClass } from "../../components/messageStyles";
import { TableScroll } from "../../components/TableScroll";
import { useCurrentUser } from "../auth/authContext";
import { RoleBadge } from "../properties/RoleBadge";
import { usePermission, usePropertyAccess } from "../properties/propertyContext";
import { roleLabel } from "../properties/roles";

export function MembersTable() {
  const { propertyId, assignable_roles } = usePropertyAccess();
  const me = useCurrentUser();
  const canChangeRole = usePermission("member.change_role");
  const canRemove = usePermission("member.remove");
  const members = useMembers(propertyId);
  const changeRole = useChangeMemberRole(propertyId);
  const removeMember = useRemoveMember(propertyId);
  // The row whose Remove was clicked once and now asks for confirmation.
  const [confirmingRemove, setConfirmingRemove] = useState<number | null>(null);

  if (members.isPending) {
    return <Loading label="Loading the team…" />;
  }
  if (members.isError) {
    return <ErrorState error={members.error} onRetry={() => void members.refetch()} />;
  }

  // Not you, and a role below yours: the same rule the backend applies.
  const canManage = (member: Member) =>
    member.user_id !== me.id && assignable_roles.includes(member.role);
  const actionError = changeRole.error ?? removeMember.error;

  return (
    <>
      {actionError !== null && (
        <p role="alert" className={`mb-4 ${errorBoxClass}`}>
          {errorMessage(actionError)}
        </p>
      )}
      <TableScroll>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-muted">
            <tr>
              <th className="py-2 font-medium">Name</th>
              <th className="py-2 font-medium">Email</th>
              <th className="py-2 font-medium">Role</th>
              <th className="py-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {members.data.map((member) => {
              const manageable = canManage(member);
              // This row's change is saving: show the new role, and lock the
              // picker so a second change can't race the first.
              const pendingRole =
                changeRole.isPending && changeRole.variables.userId === member.user_id
                  ? changeRole.variables.role
                  : undefined;
              const saving = pendingRole !== undefined;
              const removing = removeMember.isPending && removeMember.variables === member.user_id;

              return (
                <tr key={member.user_id}>
                  <td className="py-2">
                    {member.full_name}
                    {member.user_id === me.id && <span className="text-muted"> (you)</span>}
                  </td>
                  <td className="py-2 text-muted">{member.email}</td>
                  <td className="py-2">
                    {canChangeRole && manageable ? (
                      <select
                        aria-label={`Role of ${member.full_name}`}
                        value={pendingRole ?? member.role}
                        disabled={saving}
                        onChange={(event) => {
                          // Looked up rather than cast: only a role offered here can be sent.
                          const role: Role | undefined = assignable_roles.find(
                            (r) => r === event.target.value,
                          );
                          if (role !== undefined) {
                            changeRole.mutate({ userId: member.user_id, role });
                          }
                        }}
                        className="rounded-md border border-field px-2 py-1 disabled:opacity-50"
                      >
                        {assignable_roles.map((role) => (
                          <option key={role} value={role}>
                            {roleLabel[role]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <RoleBadge role={member.role} />
                    )}
                  </td>
                  <td className="py-2 text-right">
                    {canRemove &&
                      manageable &&
                      (confirmingRemove === member.user_id ? (
                        <span className="inline-flex gap-2">
                          <button
                            type="button"
                            disabled={removing}
                            onClick={() =>
                              removeMember.mutate(member.user_id, {
                                onSettled: () => setConfirmingRemove(null),
                              })
                            }
                            className={rowDangerButtonClass}
                          >
                            {removing ? "Removing…" : `Confirm remove ${member.full_name}`}
                          </button>
                          <button
                            type="button"
                            disabled={removing}
                            onClick={() => setConfirmingRemove(null)}
                            className={rowButtonClass}
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingRemove(member.user_id)}
                          className={rowButtonClass}
                        >
                          Remove <span className="sr-only">{member.full_name}</span>
                        </button>
                      ))}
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
