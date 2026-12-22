import type {
  Invitation,
  InvitationCreate,
  InvitationCreated,
  InvitationPreview,
  Member,
  MemberRoleUpdate,
  Permission,
  PropertyAccess,
  PropertyListItem,
  Role,
} from "../api/types";
import { setAccessToken } from "../api/accessToken";
import { renderApp } from "./renderApp";
import { ADA, authRoutes, newSession, PROPERTIES, type Session } from "./authBackend";
import { authorization, fakeBackend, invalidToken, json, type Route } from "./fakeBackend";

// --- One property, "Lakeside Lodge", where ADA has a role of the test's choosing ---

export const LODGE = { id: 1, name: "Lakeside Lodge" } as const;
export const LODGE_PATH = `${PROPERTIES}/${LODGE.id}`;
export const ACCESS = `${LODGE_PATH}/me`;
export const MEMBERS = `${LODGE_PATH}/members`;
export const INVITATIONS = `${LODGE_PATH}/invitations`;

// A copy of backend/app/core/permissions.py (ROLE_PERMISSIONS, assignable_roles).
// Keep the two in step: these tests trust the backend's table.
const VIEWER: Permission[] = ["property.read", "cabin.read", "guest.read", "booking.read"];
const FRONT_DESK: Permission[] = [
  ...VIEWER,
  "guest.write",
  "booking.create",
  "booking.checkin",
  "booking.checkout",
];
const MANAGER: Permission[] = [
  ...FRONT_DESK,
  "booking.cancel",
  "booking.edit_price",
  "cabin.write",
  "property.settings",
  "member.invite",
  "member.change_role",
  "member.remove",
];
export const PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: [...MANAGER, "property.delete", "ownership.transfer"],
  manager: MANAGER,
  front_desk: FRONT_DESK,
  viewer: VIEWER,
};
export const ASSIGNABLE: Record<Role, readonly Role[]> = {
  owner: ["manager", "front_desk", "viewer"],
  manager: ["front_desk", "viewer"],
  front_desk: [],
  viewer: [],
};
const RANK: Record<Role, number> = { owner: 4, manager: 3, front_desk: 2, viewer: 1 };

/** GET /properties/1/me for this role, as the backend answers it. */
export function accessFor(role: Role): PropertyAccess {
  return {
    role,
    permissions: [...PERMISSIONS[role]].sort(),
    assignable_roles: [...ASSIGNABLE[role]],
  };
}

const JOINED = "2026-12-01T10:00:00Z";
export const OLIVIA: Member = {
  user_id: 10,
  full_name: "Olivia Owner",
  email: "olivia@example.com",
  role: "owner",
  created_at: JOINED,
};
export const MAX: Member = {
  user_id: 11,
  full_name: "Max Manager",
  email: "max@example.com",
  role: "manager",
  created_at: JOINED,
};
export const VERA: Member = {
  user_id: 12,
  full_name: "Vera Viewer",
  email: "vera@example.com",
  role: "viewer",
  created_at: JOINED,
};

/**
 * The team with ADA as `role`, in the backend's order (rank, then name).
 * Olivia is the owner unless ADA is: a property has exactly one.
 */
export function membersFor(role: Role): Member[] {
  const ada: Member = {
    user_id: ADA.id,
    full_name: ADA.full_name,
    email: ADA.email,
    role,
    created_at: JOINED,
  };
  const team = [ada, MAX, VERA, ...(role === "owner" ? [] : [OLIVIA])];
  return team.sort((a, b) => RANK[b.role] - RANK[a.role] || a.full_name.localeCompare(b.full_name));
}

export const OPEN_INVITE: Invitation = {
  id: 1,
  email: "new@example.com",
  role: "viewer",
  invited_by: OLIVIA.user_id,
  expires_at: "2026-12-28T10:00:00Z",
  created_at: "2026-12-21T10:00:00Z",
};
/** The token in the link POST /invitations returns by default. */
export const CREATED_TOKEN = "tok-123";

export const PREVIEW = "/api/v1/invitations/preview";
export const ACCEPT = "/api/v1/invitations/accept";
/** A viewer invite to Lakeside Lodge, sent to ADA's address. */
export const ADA_PREVIEW: InvitationPreview = {
  property_name: LODGE.name,
  role: "viewer",
  email: ADA.email,
  expires_at: "2026-12-28T10:00:00Z",
};

/**
 * The property endpoints as the backend guards them: 401 without the
 * session's access token, 403 PERMISSION_DENIED when `role` lacks the
 * permission. Override any route through renderAt's `routes`.
 */
export function propertyRoutes(session: Session, role: Role): Record<string, Route> {
  /** The handler if the request carries the session's token and the role allows it. */
  function guarded(permission: Permission | null, handler: Route): Route {
    return (init, params) => {
      const valid =
        session.accessToken !== null && authorization(init) === `Bearer ${session.accessToken}`;
      if (!valid) return invalidToken();
      if (permission !== null && !PERMISSIONS[role].includes(permission)) {
        return json(403, {
          error: {
            code: "PERMISSION_DENIED",
            message: "You do not have permission to perform this action",
          },
        });
      }
      return handler(init, params);
    };
  }

  const list: PropertyListItem[] = [{ ...LODGE, role }];
  return {
    [`GET ${PROPERTIES}`]: guarded(null, () => json(200, list)),
    [`GET ${ACCESS}`]: guarded("property.read", () => json(200, accessFor(role))),
    [`GET ${MEMBERS}`]: guarded("property.read", () => json(200, membersFor(role))),
    [`PATCH ${MEMBERS}/:uid`]: guarded("member.change_role", (init, params) => {
      const member = membersFor(role).find((m) => String(m.user_id) === params.uid);
      if (member === undefined) return memberNotFound();
      const { role: newRole } = bodyOf(init) as MemberRoleUpdate;
      return json(200, { ...member, role: newRole });
    }),
    [`DELETE ${MEMBERS}/:uid`]: guarded("member.remove", () => new Response(null, { status: 204 })),
    [`GET ${INVITATIONS}`]: guarded("member.invite", () => json(200, [OPEN_INVITE])),
    [`POST ${INVITATIONS}`]: guarded("member.invite", (init) => {
      const created: InvitationCreated = {
        ...OPEN_INVITE,
        id: 2,
        invited_by: ADA.id,
        ...(bodyOf(init) as InvitationCreate),
        token: CREATED_TOKEN,
      };
      return json(201, created);
    }),
    [`POST ${PREVIEW}`]: guarded(null, () => json(200, ADA_PREVIEW)),
    [`POST ${ACCEPT}`]: guarded(null, () => json(200, { property_id: LODGE.id, role: "viewer" })),
  };
}

/** The JSON body a request sent. */
export function bodyOf(init: RequestInit): unknown {
  return JSON.parse(String(init.body));
}

function memberNotFound(): Response {
  return apiError(404, "MEMBER_NOT_FOUND", "Member not found");
}

/** The backend's { error: { code, message } } with this status. */
export function apiError(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message } });
}

/**
 * Renders the app at `path` with a fresh QueryClient, ADA as `role` at
 * Lakeside Lodge, and `routes` on top of the defaults (same key replaces a
 * default). loggedIn: ADA's refresh cookie is valid, so the session restores;
 * false starts logged out.
 */
export function renderAt(
  path: string,
  {
    role = "owner",
    routes = {},
    loggedIn = true,
  }: { role?: Role; routes?: Record<string, Route>; loggedIn?: boolean } = {},
) {
  setAccessToken(null);
  const session = newSession({ cookieValid: loggedIn });
  const fetchMock = fakeBackend({
    ...authRoutes(session),
    ...propertyRoutes(session, role),
    ...routes,
  });
  const queryClient = renderApp(path);
  return { fetchMock, queryClient, session };
}
