import { usePermission } from "../properties/propertyContext";
import { InviteSection } from "./InviteSection";
import { MembersTable } from "./MembersTable";

/** /p/:pid/members. Controls are hidden for usability only; the API is the guard. */
export function TeamPage() {
  const canInvite = usePermission("member.invite");

  return (
    <div className="flex flex-col gap-10">
      <section>
        <h2 className="mb-4 text-lg font-medium text-gray-900">Team</h2>
        <MembersTable />
      </section>
      {/* Not even mounted without the permission, so its list query (a 403
          for this user) is never sent. */}
      {canInvite && <InviteSection />}
    </div>
  );
}
