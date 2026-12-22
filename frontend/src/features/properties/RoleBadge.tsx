import type { Role } from "../../api/types";
import { roleLabel } from "./roles";

export function RoleBadge({ role }: { role: Role }) {
  return (
    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
      {roleLabel[role]}
    </span>
  );
}
