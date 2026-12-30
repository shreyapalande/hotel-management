import type {
  AvailabilityItem,
  Booking,
  BookingCreate,
  BookingStatus,
  Cabin,
  CabinCreate,
  CabinUpdate,
  CheckInInput,
  CheckInQuote,
  Guest,
  GuestCreate,
  GuestUpdate,
  Invitation,
  InvitationCreate,
  InvitationCreated,
  InvitationPreview,
  Member,
  MemberRoleUpdate,
  Permission,
  Property,
  PropertyAccess,
  PropertyListItem,
  PropertySettingsUpdate,
  Role,
  Today,
} from "../api/types";
import type { ReactNode } from "react";

import { setAccessToken } from "../api/accessToken";
import { renderApp } from "./renderApp";
import { ADA, authRoutes, demoUser, newSession, PROPERTIES, type Session } from "./authBackend";
import { authorization, fakeBackend, invalidToken, json, type Route } from "./fakeBackend";

// --- One property, "Lakeside Lodge", where ADA has a role of the test's choosing ---

export const LODGE = { id: 1, name: "Lakeside Lodge" } as const;
export const LODGE_PATH = `${PROPERTIES}/${LODGE.id}`;
export const ACCESS = `${LODGE_PATH}/me`;
export const MEMBERS = `${LODGE_PATH}/members`;
export const INVITATIONS = `${LODGE_PATH}/invitations`;
export const CABINS = `${LODGE_PATH}/cabins`;
export const GUESTS = `${LODGE_PATH}/guests`;
export const BOOKINGS = `${LODGE_PATH}/bookings`;
export const TODAY = `${LODGE_PATH}/today`;
export const AVAILABILITY = `${LODGE_PATH}/availability`;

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

// --- Cabins and guests ---

const CREATED = "2026-12-20T10:00:00Z";
export const BIRCH: Cabin = {
  id: 1,
  name: "Birch",
  max_capacity: 2,
  regular_price: "120.00",
  discount: "0.00",
  image_url: null,
  archived_at: null,
  created_at: CREATED,
};
export const CEDAR: Cabin = {
  ...BIRCH,
  id: 2,
  name: "Cedar",
  max_capacity: 4,
  regular_price: "200.00",
  discount: "20.00",
};
export const ANN: Guest = {
  id: 1,
  full_name: "Ann Archer",
  email: "ann@example.com",
  phone: "+44 20 7946 0001",
  nationality: "British",
  notes: null,
  created_at: CREATED,
};
export const BOB: Guest = {
  id: 2,
  full_name: "Bob Baker",
  email: null,
  phone: null,
  nationality: null,
  notes: null,
  created_at: CREATED,
};

// --- Bookings and availability ---

/** Lakeside Lodge's breakfast price, per guest per night. */
export const BREAKFAST = "15.00";

/** Lakeside Lodge's settings, times with seconds as the backend sends them. */
export const LODGE_SETTINGS: Property = {
  ...LODGE,
  timezone: "Europe/London",
  min_nights: 1,
  max_nights: 30,
  max_guests_per_booking: 4,
  breakfast_price: BREAKFAST,
  check_in_time: "15:00:00",
  check_out_time: "11:00:00",
  created_at: CREATED,
};

/** Ann in Cedar, 5 to 8 January 2027 (3 nights), 2 guests, breakfast: unconfirmed. */
export const ANN_AT_CEDAR: Booking = {
  id: 1,
  cabin: { id: CEDAR.id, name: CEDAR.name },
  guest: { id: ANN.id, name: ANN.full_name },
  check_in: "2027-01-05",
  check_out: "2027-01-08",
  num_guests: 2,
  status: "unconfirmed",
  has_breakfast: true,
  cabin_price: "540.00", // (200 - 20) x 3 nights
  extras_price: "90.00", // 15 x 3 nights x 2 guests
  total_price: "630.00",
  is_paid: false,
  notes: null,
  checked_in_at: null,
  checked_out_at: null,
  created_at: CREATED,
  updated_at: CREATED,
};
/** Bob in Birch, cancelled: Cancel isn't offered for it. */
export const BOB_AT_BIRCH: Booking = {
  ...ANN_AT_CEDAR,
  id: 2,
  cabin: { id: BIRCH.id, name: BIRCH.name },
  guest: { id: BOB.id, name: BOB.full_name },
  check_in: "2027-01-10",
  check_out: "2027-01-12",
  num_guests: 1,
  status: "cancelled",
  has_breakfast: false,
  cabin_price: "240.00",
  extras_price: "0.00",
  total_price: "240.00",
};

/** GET /today as the backend builds it (list_today), when the hotel's date is `date`. */
export function todayFor(bookings: readonly Booking[], date: string): Today {
  const inHouse = bookings.filter((b) => b.status === "checked_in");
  return {
    date,
    arrivals: bookings.filter(
      (b) => b.status === "unconfirmed" && b.check_in <= date && b.check_out > date,
    ),
    departures: inHouse.filter((b) => b.check_out <= date),
    staying: inHouse.filter((b) => b.check_out > date),
  };
}

/** Money as the backend sends it, from whole cents: "540.00". */
function money(cents: number): string {
  return (cents / 100).toFixed(2);
}
function cents(value: string): number {
  return Math.round(Number(value) * 100);
}

/**
 * GET /availability as the backend answers it for Birch and Cedar: every
 * cabin that sleeps num_guests, with its finished prices (the server's job;
 * the page must only show them). Nothing is ever booked here: a test that
 * needs a cabin to be taken overrides the route.
 */
export function availabilityFor(query: URLSearchParams): AvailabilityItem[] {
  const checkIn = query.get("check_in") ?? "";
  const checkOut = query.get("check_out") ?? "";
  const guests = Number(query.get("num_guests") ?? "1");
  const breakfast = query.get("has_breakfast") === "true";
  const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);
  return [BIRCH, CEDAR]
    .filter((c) => c.max_capacity >= guests)
    .map((c) => {
      const cabinCents = (cents(c.regular_price) - cents(c.discount)) * nights;
      const extrasCents = breakfast ? cents(BREAKFAST) * nights * guests : 0;
      return {
        cabin: { id: c.id, name: c.name, max_capacity: c.max_capacity, image_url: c.image_url },
        nights,
        cabin_price: money(cabinCents),
        extras_price: money(extrasCents),
        total_price: money(cabinCents + extrasCents),
      };
    });
}

/** When the fake checks guests in and out: 20:42 in London, 3:42 PM in New York. */
export const DESK_TIME = "2027-01-05T20:42:00Z";

/** GET .../check-in as the backend prices it: breakfast for the whole stay, unless included. */
export function quoteFor(booking: Booking, breakfastPrice: string): CheckInQuote {
  if (booking.has_breakfast) {
    return { total: booking.total_price, breakfast_extra: null, total_with_breakfast: null };
  }
  const nights = Math.round(
    (Date.parse(booking.check_out) - Date.parse(booking.check_in)) / 86_400_000,
  );
  const extra = cents(breakfastPrice) * nights * booking.num_guests;
  return {
    total: booking.total_price,
    breakfast_extra: money(extra),
    total_with_breakfast: money(cents(booking.total_price) + extra),
  };
}

/** `count` cabins named Cabin 1, Cabin 2..., for lists longer than a page. */
export function manyCabins(count: number): Cabin[] {
  return Array.from({ length: count }, (_, i) => ({ ...BIRCH, id: i + 1, name: `Cabin ${i + 1}` }));
}

/** `count` guests named Guest 1, Guest 2..., for lists longer than a page. */
export function manyGuests(count: number): Guest[] {
  return Array.from({ length: count }, (_, i) => ({
    ...BOB,
    id: i + 1,
    full_name: `Guest ${i + 1}`,
  }));
}

/**
 * One page of `items` as the backend pages it (20 a page): a page past the
 * end has no items but the real total. Filtering and sorting are not copied:
 * page tests check the query the page sends, the backend tests the rest.
 */
export function pageOf<T>(items: readonly T[], query: URLSearchParams) {
  const pageSize = 20;
  const page = Number(query.get("page") ?? "1");
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length,
    page,
    page_size: pageSize,
  };
}

/** What the fake hotel starts with. */
type Lodge = {
  bookings?: readonly Booking[];
  /** The hotel's date, "YYYY-MM-DD": the server's, whatever the computer's clock says. */
  today?: string;
};

/**
 * The property endpoints as the backend guards them: 401 without the
 * session's access token, 403 PERMISSION_DENIED when `role` lacks the
 * permission. Override any route through renderAt's `routes`.
 * Like the server, it remembers writes to bookings: a checked-out one is
 * checked out in every later answer, and gone from Today.
 */
export function propertyRoutes(
  session: Session,
  ownRole: Role,
  { bookings: initial = [ANN_AT_CEDAR, BOB_AT_BIRCH], today = ANN_AT_CEDAR.check_in }: Lodge = {},
): Record<string, Route> {
  /** A demo login brings its own role. */
  const roleNow = () => session.demoRole ?? ownRole;
  let bookings = [...initial];
  /** Moves a booking from one status to another; any other status is a 409. */
  function move(
    id: string,
    from: BookingStatus,
    to: BookingStatus,
    action: string,
    more: Partial<Booking> = {},
  ): Response {
    const booking = bookings.find((b) => String(b.id) === id);
    if (booking === undefined) return bookingNotFound();
    if (booking.status !== from) {
      return apiError(409, "INVALID_STATUS", `${action}; this one is ${booking.status}`);
    }
    const moved: Booking = { ...booking, ...more, status: to };
    bookings = bookings.map((b) => (b.id === moved.id ? moved : b));
    return json(200, moved);
  }

  /** The handler if the request carries the session's token and the role allows it. */
  function guarded(permission: Permission | null, handler: Route): Route {
    return (init, params, query) => {
      const valid =
        session.accessToken !== null && authorization(init) === `Bearer ${session.accessToken}`;
      if (!valid) return invalidToken();
      if (permission !== null && !PERMISSIONS[roleNow()].includes(permission)) {
        return json(403, {
          error: {
            code: "PERMISSION_DENIED",
            message: "You do not have permission to perform this action",
          },
        });
      }
      return handler(init, params, query);
    };
  }

  // Changed by PATCH, so a test sees the saved name in the list too.
  let settings = LODGE_SETTINGS;
  const list = (): PropertyListItem[] => [
    { id: settings.id, name: settings.name, role: roleNow() },
  ];
  return {
    [`GET ${PROPERTIES}`]: guarded(null, () => json(200, list())),
    [`GET ${LODGE_PATH}`]: guarded("property.read", () => json(200, settings)),
    [`PATCH ${LODGE_PATH}`]: guarded("property.settings", (init) => {
      const changes = bodyOf(init) as PropertySettingsUpdate;
      settings = { ...settings, ...changes } as Property;
      return json(200, settings);
    }),
    [`GET ${ACCESS}`]: guarded("property.read", () => json(200, accessFor(roleNow()))),
    [`GET ${MEMBERS}`]: guarded("property.read", () => json(200, membersFor(roleNow()))),
    [`PATCH ${MEMBERS}/:uid`]: guarded("member.change_role", (init, params) => {
      const member = membersFor(roleNow()).find((m) => String(m.user_id) === params.uid);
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
    [`GET ${CABINS}`]: guarded("cabin.read", (_init, _params, query) =>
      json(200, pageOf([BIRCH, CEDAR], query)),
    ),
    [`POST ${CABINS}`]: guarded("cabin.write", (init) =>
      json(201, { ...BIRCH, id: 3, ...(bodyOf(init) as CabinCreate) }),
    ),
    [`PATCH ${CABINS}/:cid`]: guarded("cabin.write", (init, params) => {
      const cabin = [BIRCH, CEDAR].find((c) => String(c.id) === params.cid);
      if (cabin === undefined) return apiError(404, "CABIN_NOT_FOUND", "Cabin not found");
      return json(200, { ...cabin, ...(bodyOf(init) as CabinUpdate) });
    }),
    [`GET ${CABINS}/:cid`]: guarded("cabin.read", (_init, params) => {
      const cabin = [BIRCH, CEDAR].find((c) => String(c.id) === params.cid);
      if (cabin === undefined) return apiError(404, "CABIN_NOT_FOUND", "Cabin not found");
      return json(200, cabin);
    }),
    [`DELETE ${CABINS}/:cid`]: guarded("cabin.write", () => new Response(null, { status: 204 })),
    [`POST ${CABINS}/:cid/restore`]: guarded("cabin.write", () => json(200, BIRCH)),
    [`GET ${GUESTS}`]: guarded("guest.read", (_init, _params, query) => {
      // A rough stand-in for the backend's search: names only.
      const q = (query.get("q") ?? "").toLowerCase();
      const found = [ANN, BOB].filter((g) => g.full_name.toLowerCase().includes(q));
      return json(200, pageOf(found, query));
    }),
    [`GET ${GUESTS}/:gid`]: guarded("guest.read", (_init, params) => {
      const guest = [ANN, BOB].find((g) => String(g.id) === params.gid);
      if (guest === undefined) return apiError(404, "GUEST_NOT_FOUND", "Guest not found");
      return json(200, guest);
    }),
    [`POST ${GUESTS}`]: guarded("guest.write", (init) =>
      json(201, { ...BOB, id: 3, ...(bodyOf(init) as GuestCreate) }),
    ),
    [`PATCH ${GUESTS}/:gid`]: guarded("guest.write", (init, params) => {
      const guest = [ANN, BOB].find((g) => String(g.id) === params.gid);
      if (guest === undefined) return apiError(404, "GUEST_NOT_FOUND", "Guest not found");
      return json(200, { ...guest, ...(bodyOf(init) as GuestUpdate) });
    }),
    [`GET ${AVAILABILITY}`]: guarded("booking.read", (_init, _params, query) =>
      json(200, availabilityFor(query)),
    ),
    [`GET ${BOOKINGS}`]: guarded("booking.read", (_init, _params, query) =>
      json(200, pageOf(bookings, query)),
    ),
    [`GET ${TODAY}`]: guarded("booking.read", () => json(200, todayFor(bookings, today))),
    [`GET ${BOOKINGS}/:bid`]: guarded("booking.read", (_init, params) => {
      const booking = bookings.find((b) => String(b.id) === params.bid);
      if (booking === undefined) return bookingNotFound();
      return json(200, booking);
    }),
    [`POST ${BOOKINGS}`]: guarded("booking.create", (init) => {
      // The booking as the server makes it: its prices, the names it loads.
      const body = bodyOf(init) as BookingCreate;
      const query = new URLSearchParams({
        check_in: body.check_in,
        check_out: body.check_out,
        num_guests: String(body.num_guests),
        has_breakfast: String(body.has_breakfast ?? false),
      });
      const item = availabilityFor(query).find((a) => a.cabin.id === body.cabin_id);
      const guest = [ANN, BOB].find((g) => g.id === body.guest_id);
      if (item === undefined) return apiError(404, "CABIN_NOT_FOUND", "Cabin not found");
      if (guest === undefined) return apiError(404, "GUEST_NOT_FOUND", "Guest not found");
      const created: Booking = {
        ...ANN_AT_CEDAR,
        id: 3,
        cabin: { id: item.cabin.id, name: item.cabin.name },
        guest: { id: guest.id, name: guest.full_name },
        check_in: body.check_in,
        check_out: body.check_out,
        num_guests: body.num_guests,
        has_breakfast: body.has_breakfast ?? false,
        cabin_price: item.cabin_price,
        extras_price: item.extras_price,
        total_price: item.total_price,
        notes: body.notes ?? null,
      };
      bookings = [...bookings, created];
      return json(201, created);
    }),
    [`POST ${BOOKINGS}/:bid/cancel`]: guarded("booking.cancel", (_init, params) =>
      move(params.bid, "unconfirmed", "cancelled", "Only unconfirmed bookings can be cancelled"),
    ),
    [`POST ${BOOKINGS}/:bid/check-out`]: guarded("booking.checkout", (_init, params) =>
      move(params.bid, "checked_in", "checked_out", "Only checked-in bookings can be checked out", {
        checked_out_at: DESK_TIME,
      }),
    ),
    [`GET ${BOOKINGS}/:bid/check-in`]: guarded("booking.checkin", (_init, params) => {
      const booking = bookings.find((b) => String(b.id) === params.bid);
      if (booking === undefined) return bookingNotFound();
      return json(200, quoteFor(booking, settings.breakfast_price));
    }),
    [`POST ${BOOKINGS}/:bid/check-in`]: guarded("booking.checkin", (init, params) => {
      const booking = bookings.find((b) => String(b.id) === params.bid);
      if (booking === undefined) return bookingNotFound();
      const input = bodyOf(init) as CheckInInput;
      const quote = quoteFor(booking, settings.breakfast_price);
      const extra = input.add_breakfast ? quote.breakfast_extra : null;
      const total = (extra === null ? null : quote.total_with_breakfast) ?? quote.total;
      if (booking.status === "unconfirmed") {
        if (today < booking.check_in) return apiError(409, "TOO_EARLY", "Too early");
        if (today >= booking.check_out) return apiError(409, "STAY_ENDED", "Ended");
        if (cents(String(input.amount_paid)) !== cents(total)) {
          return apiError(409, "TOTAL_CHANGED", "The amount paid doesn't match the total");
        }
        if (bookings.some((b) => b.cabin.id === booking.cabin.id && b.status === "checked_in")) {
          return apiError(409, "CABIN_OCCUPIED", "The cabin still has a guest checked in");
        }
      }
      return move(params.bid, "unconfirmed", "checked_in", "Only unconfirmed can be checked in", {
        is_paid: true,
        checked_in_at: DESK_TIME,
        total_price: total,
        ...(extra !== null && {
          has_breakfast: true,
          extras_price: money(cents(booking.extras_price) + cents(extra)),
        }),
      });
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

function bookingNotFound(): Response {
  return apiError(404, "BOOKING_NOT_FOUND", "Booking not found");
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
    extra,
    lodge,
    demo,
    browserRouter = false,
  }: {
    role?: Role;
    routes?: Record<string, Route>;
    loggedIn?: boolean;
    /** Rendered inside the router, next to the app (see renderApp). */
    extra?: ReactNode;
    /** The hotel's bookings and date, when the defaults don't fit. */
    lodge?: Lodge;
    /** The demo is on. With a role: that demo user is logged in, instead of ADA. */
    demo?: Role | "logged out";
    /** The router main.tsx uses, on the test's window.history, instead of a memory router. */
    browserRouter?: boolean;
  } = {},
) {
  setAccessToken(null);
  const session = newSession({ cookieValid: loggedIn && demo !== "logged out" });
  if (demo !== undefined) {
    session.demoEnabled = true;
    if (demo !== "logged out") {
      session.demoRole = demo;
      session.user = demoUser(demo);
    }
  }
  const fetchMock = fakeBackend({
    ...authRoutes(session),
    ...propertyRoutes(session, role, lodge),
    ...routes,
  });
  const queryClient = renderApp(path, extra, browserRouter);
  return { fetchMock, queryClient, session };
}
