// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAccessToken, setAccessToken } from "../../api/accessToken";
import { meQueryKey } from "../../api/auth";
import {
  ADA,
  ADA_PASSWORD,
  authBackend,
  gate,
  LOGIN,
  ME,
  newSession,
  REFRESH,
  REGISTER,
  TAKEN_EMAIL,
} from "../../test/authBackend";
import { callsTo, fakeBackend, json } from "../../test/fakeBackend";
import { errorOf } from "../../test/form";
import { renderApp } from "../../test/renderApp";

let user: UserEvent;

beforeEach(() => {
  setAccessToken(null);
  user = userEvent.setup();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function field(label: string): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>(label);
}

function bodyOf(init: RequestInit): unknown {
  return JSON.parse(String(init.body));
}

async function logIn(email: string, password: string) {
  await user.type(field("Email"), email);
  await user.type(field("Password"), password);
  await user.click(screen.getByRole("button", { name: "Log in" }));
}

describe("login", () => {
  it("shows the schema's messages and sends nothing", async () => {
    const fetchMock = authBackend(newSession());
    renderApp("/login");
    await screen.findByRole("heading", { name: "Log in" });

    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(errorOf("Email")).toBe("Enter a valid email address");
    expect(errorOf("Password")).toBe("Enter your password");
    expect(field("Email").getAttribute("aria-invalid")).toBe("true");
    expect(callsTo(fetchMock, LOGIN)).toHaveLength(0);
  });

  it("logs in, sends the trimmed email, and goes home", async () => {
    const fetchMock = authBackend(newSession());
    const queryClient = renderApp("/login");
    await screen.findByRole("heading", { name: "Log in" });

    await logIn(`  ${ADA.email} `, ADA_PASSWORD);

    await screen.findByRole("heading", { name: "Your properties" });
    expect(bodyOf(callsTo(fetchMock, LOGIN)[0])).toEqual({
      email: ADA.email,
      password: ADA_PASSWORD,
    });
    expect(getAccessToken()).not.toBeNull();
    expect(queryClient.getQueryData(meQueryKey)).toEqual(ADA);
  });

  it("goes back to the page the user was sent away from", async () => {
    authBackend(newSession());
    renderApp({ pathname: "/login", state: { from: "/no-such-page" } });
    await screen.findByRole("heading", { name: "Log in" });

    await logIn(ADA.email, ADA_PASSWORD);

    await screen.findByRole("heading", { name: "Page not found" });
  });

  it("shows a wrong password above the form, without refreshing", async () => {
    const fetchMock = authBackend(newSession());
    renderApp("/login");
    await screen.findByRole("heading", { name: "Log in" });

    await logIn(ADA.email, "wrong password");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Incorrect email or password");
    screen.getByRole("heading", { name: "Log in" });
    expect(callsTo(fetchMock, REFRESH)).toHaveLength(1); // only the page load's
  });

  it("disables the button while the request runs", async () => {
    const submit = gate();
    authBackend(newSession({ submitDone: submit.done }));
    renderApp("/login");
    await screen.findByRole("heading", { name: "Log in" });

    await logIn(ADA.email, ADA_PASSWORD);

    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Logging in…" });
    expect(button.disabled).toBe(true);
    submit.open();
    await screen.findByRole("heading", { name: "Your properties" });
  });

  it("explains a network error", async () => {
    authBackend(newSession());
    renderApp("/login");
    await screen.findByRole("heading", { name: "Log in" });
    // From now on, every request fails like fetch does when offline.
    fakeBackend({
      [LOGIN]: () => {
        throw new TypeError("Failed to fetch");
      },
    });

    await logIn(ADA.email, ADA_PASSWORD);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Can't reach the server. Check your connection and try again.");
  });

  it("logs in again after logging out in the same tab", async () => {
    const fetchMock = authBackend(newSession({ cookieValid: true }));
    const queryClient = renderApp();
    await screen.findByRole("heading", { name: "Your properties" });

    await user.click(screen.getByRole("button", { name: "Log out" }));
    await screen.findByRole("heading", { name: "Log in" });
    // Logout left "me" as null; logging in must replace it, not keep it.
    expect(queryClient.getQueryData(meQueryKey)).toBeNull();

    await logIn(ADA.email, ADA_PASSWORD);

    await screen.findByRole("heading", { name: "Your properties" });
    expect(queryClient.getQueryData(meQueryKey)).toEqual(ADA);
    // Page load: /me 401 + retry. Login: one /me with the new token.
    expect(callsTo(fetchMock, ME)).toHaveLength(3);
  });
});

describe("register", () => {
  async function fillIn(values: { name?: string; email?: string; password?: string }) {
    if (values.name !== undefined) await user.type(field("Name"), values.name);
    if (values.email !== undefined) await user.type(field("Email"), values.email);
    if (values.password !== undefined) await user.type(field("Password"), values.password);
    await user.click(screen.getByRole("button", { name: "Create account" }));
  }

  async function openRegister() {
    renderApp("/register");
    await screen.findByRole("heading", { name: "Create an account" });
  }

  it("uses autocomplete hints that password managers understand", async () => {
    authBackend(newSession());
    await openRegister();

    expect(field("Name").autocomplete).toBe("name");
    expect(field("Email").autocomplete).toBe("email");
    expect(field("Password").autocomplete).toBe("new-password");
  });

  it("shows the schema's messages and sends nothing", async () => {
    const fetchMock = authBackend(newSession());
    await openRegister();

    await fillIn({ name: "   ", email: "not-an-email", password: "short" });

    expect(errorOf("Name")).toBe("Enter your name");
    expect(errorOf("Email")).toBe("Enter a valid email address");
    expect(errorOf("Password")).toBe("Use at least 8 characters");
    expect(callsTo(fetchMock, REGISTER)).toHaveLength(0);
  });

  it("creates the account and goes home", async () => {
    const fetchMock = authBackend(newSession());
    await openRegister();

    await fillIn({
      name: " Grace Hopper ",
      email: "grace@example.com",
      password: "a long password",
    });

    await screen.findByRole("heading", { name: "Your properties" });
    screen.getByText("Grace Hopper"); // the header shows who is logged in
    expect(bodyOf(callsTo(fetchMock, REGISTER)[0])).toEqual({
      full_name: "Grace Hopper",
      email: "grace@example.com",
      password: "a long password",
    });
  });

  it("shows a taken email under the email field", async () => {
    authBackend(newSession());
    await openRegister();

    await fillIn({ name: "Ada", email: TAKEN_EMAIL, password: "a long password" });

    await screen.findByText("An account with this email already exists");
    expect(errorOf("Email")).toBe("An account with this email already exists");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("puts a 422's messages under their fields", async () => {
    authBackend(newSession());
    await openRegister();
    fakeBackend({
      [REGISTER]: () =>
        json(422, {
          error: {
            code: "VALIDATION_ERROR",
            message: "Some fields are invalid",
            fields: {
              email: "value is not a valid email address",
              password: "String should have at most 128 characters",
            },
          },
        }),
    });

    await fillIn({ name: "Ada", email: "ada@example.com", password: "a long password" });

    await screen.findByText("value is not a valid email address");
    expect(errorOf("Email")).toBe("value is not a valid email address");
    expect(errorOf("Password")).toBe("String should have at most 128 characters");
    expect(errorOf("Name")).toBeNull();
  });

  it("clears a server error once the field is edited", async () => {
    authBackend(newSession());
    await openRegister();
    await fillIn({ name: "Ada", email: TAKEN_EMAIL, password: "a long password" });
    await screen.findByText("An account with this email already exists");

    await user.clear(field("Email"));
    await user.type(field("Email"), "ada2@example.com");

    expect(errorOf("Email")).toBeNull();
  });
});

describe.each([
  ["/login", "Log in", "Create one", "/register"],
  ["/register", "Create an account", "Log in", "/login"],
])("the layout of %s", (path, title, link, target) => {
  it("has one picture for each width, a plain logo and the link to the other page", async () => {
    authBackend(newSession());
    renderApp(path);
    await screen.findByRole("heading", { name: title });

    // One <img>, so the browser downloads one file
    const images = document.querySelectorAll("img");
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute("alt")).toBe("");
    expect(images[0].getAttribute("src")).toMatch(/hills\.svg/);
    const wide = images[0].parentElement?.querySelector("source");
    expect(wide?.getAttribute("srcset")).toMatch(/hills-tall\.svg/);

    expect(screen.getByText("Cabins").closest("a")).toBeNull();
    expect(screen.getByRole("link", { name: link }).getAttribute("href")).toBe(target);
  });
});
