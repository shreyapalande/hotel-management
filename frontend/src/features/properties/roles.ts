import type { Role } from "../../api/types";

/** Every role, highest first. `satisfies` keeps the list inside the generated Role union. */
export const ROLES = [
  "owner",
  "manager",
  "front_desk",
  "viewer",
] as const satisfies readonly Role[];

/** Record<Role, ...>: a new role in the API is a compile error here until it has a label. */
export const roleLabel: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  front_desk: "Front desk",
  viewer: "Viewer",
};
