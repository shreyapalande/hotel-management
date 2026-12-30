import type { Role, User } from "../api/types";
import {
  authorization,
  fakeBackend,
  invalidToken,
  json,
  refreshed,
  type Route,
} from "./fakeBackend";

export const ME = "/api/v1/users/me";
export const REFRESH = "/api/v1/auth/refresh";
export const LOGIN = "/api/v1/auth/login";
export const REGISTER = "/api/v1/auth/register";
export const DEMO = "/api/v1/auth/demo";
export const LOGOUT = "/api/v1/auth/logout";
/** Home (/properties) loads this; these tests only need it to answer. */
export const PROPERTIES = "/api/v1/properties";

export const ADA: User = {
  id: 1,
  email: "ada@example.com",
  full_name: "Ada Lovelace",
  is_demo: false,
  created_at: "2026-12-01T10:00:00Z",
};
export const ADA_PASSWORD = "correct horse battery";
/** Register answers 409 EMAIL_TAKEN for this one. */
export const TAKEN_EMAIL = ADA.email;

/** The backend's side of one browser: its refresh cookie and the tokens it issued. */
export type Session = {
  cookieValid: boolean;
  /** Every route answers 503, like a host whose app isn't running. */
  down: boolean;
  accessToken: string | null;
  /** Who the cookie and access token belong to. */
  user: User;
  /** Login and register answer only once this resolves. */
  submitDone: Promise<void>;
  /** /logout answers only once this resolves. */
  logoutDone: Promise<void>;
  logoutStatus: number;
  demoEnabled: boolean;
  /** GET /auth/demo answers only once this resolves. */
  demoStatusDone: Promise<void>;
  /** The demo role logged in last; null for ADA's own role (see propertyRoutes). */
  demoRole: Role | null;
};

/** The shared demo user with this role. */
export function demoUser(role: Role): User {
  return {
    id: 50 + ["owner", "manager", "front_desk", "viewer"].indexOf(role),
    email: `${role}@demo.invalid`,
    full_name: `Demo ${role}`,
    is_demo: true,
    created_at: "2026-12-29T10:00:00Z",
  };
}

export function newSession(overrides: Partial<Session> = {}): Session {
  return {
    cookieValid: false,
    down: false,
    accessToken: null,
    user: ADA,
    submitDone: Promise.resolve(),
    logoutDone: Promise.resolve(),
    logoutStatus: 204,
    demoEnabled: false,
    demoStatusDone: Promise.resolve(),
    demoRole: null,
    ...overrides,
  };
}

function bodyOf(init: RequestInit): Record<string, unknown> {
  return JSON.parse(String(init.body)) as Record<string, unknown>;
}

/** The auth endpoints as the backend behaves, on top of fakeBackend. */
export function authBackend(session: Session) {
  return fakeBackend(authRoutes(session));
}

/** authBackend's routes, to combine with others (see propertyBackend). */
export function authRoutes(session: Session): Record<string, Route> {
  const unavailable = () => new Response("Service Unavailable", { status: 503 });
  let issued = 0;

  /** What login and register do on success: set the cookie, return an access token. */
  function startSession(user: User, status: number): Response {
    session.user = user;
    session.cookieValid = true;
    issued += 1;
    session.accessToken = `token-${issued}`;
    return json(status, { access_token: session.accessToken, token_type: "bearer" });
  }

  return {
    [ME]: (init) => {
      if (session.down) return unavailable();
      const valid =
        session.accessToken !== null && authorization(init) === `Bearer ${session.accessToken}`;
      return valid ? json(200, session.user) : invalidToken();
    },
    [REFRESH]: () => {
      if (session.down) return unavailable();
      if (!session.cookieValid) {
        return json(401, {
          error: { code: "INVALID_REFRESH_TOKEN", message: "Invalid or expired session" },
        });
      }
      issued += 1;
      session.accessToken = `token-${issued}`;
      return refreshed(session.accessToken);
    },
    [LOGIN]: async (init) => {
      await session.submitDone;
      const body = bodyOf(init);
      if (body.email === ADA.email && body.password === ADA_PASSWORD) {
        return startSession(ADA, 200);
      }
      // No WWW-Authenticate: a wrong password must not trigger a refresh.
      return json(401, {
        error: { code: "INVALID_CREDENTIALS", message: "Incorrect email or password" },
      });
    },
    [`GET ${DEMO}`]: async () => {
      await session.demoStatusDone;
      return session.down ? unavailable() : json(200, { enabled: session.demoEnabled });
    },
    [`POST ${DEMO}`]: async (init) => {
      await session.submitDone;
      if (!session.demoEnabled) {
        return json(404, {
          error: { code: "DEMO_NOT_AVAILABLE", message: "The demo isn't available" },
        });
      }
      session.demoRole = bodyOf(init).role as Role;
      return startSession(demoUser(session.demoRole), 200);
    },
    [REGISTER]: async (init) => {
      await session.submitDone;
      const body = bodyOf(init);
      if (body.email === TAKEN_EMAIL) {
        return json(409, {
          error: { code: "EMAIL_TAKEN", message: "An account with this email already exists" },
        });
      }
      return startSession(
        {
          id: 2,
          email: String(body.email),
          full_name: String(body.full_name),
          is_demo: false,
          created_at: "2026-12-20T10:00:00Z",
        },
        201,
      );
    },
    [`GET ${PROPERTIES}`]: () => (session.down ? unavailable() : json(200, [])),
    [LOGOUT]: async () => {
      await session.logoutDone;
      if (session.logoutStatus !== 204) {
        return new Response("Bad gateway", { status: session.logoutStatus });
      }
      session.cookieValid = false;
      return new Response(null, { status: 204 });
    },
  };
}

/** A promise and the function that resolves it, to hold a fake response back. */
export function gate(): { done: Promise<void>; open: () => void } {
  let open!: () => void;
  const done = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { done, open };
}
