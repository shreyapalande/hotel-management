import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeBackend, json, queriesTo } from "./fakeBackend";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function bodyOf(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(path, init);
  return response.json();
}

describe("fakeBackend", () => {
  it("matches a path for any method when the key has no method", async () => {
    fakeBackend({ "/a": () => json(200, "any") });
    expect(await bodyOf("/a")).toBe("any");
    expect(await bodyOf("/a", { method: "DELETE" })).toBe("any");
  });

  it("matches the method, GET when init has none", async () => {
    fakeBackend({
      "GET /a": () => json(200, "get"),
      "POST /a": () => json(200, "post"),
    });
    expect(await bodyOf("/a")).toBe("get");
    expect(await bodyOf("/a", { method: "post" })).toBe("post");
    expect(() => fetch("/a", { method: "PATCH" })).toThrow("No fake route for PATCH /a");
  });

  it("passes :name segments as params", async () => {
    fakeBackend({
      "DELETE /p/:pid/members/:uid": (_init, params) => json(200, params),
    });
    expect(await bodyOf("/p/1/members/12", { method: "DELETE" })).toEqual({
      pid: "1",
      uid: "12",
    });
    expect(() => fetch("/p/1/members", { method: "DELETE" })).toThrow("No fake route");
  });

  it("prefers an exact path, then a method-specific key", async () => {
    fakeBackend({
      "/p/:pid": () => json(200, "pattern, any method"),
      "GET /p/:pid": () => json(200, "pattern, GET"),
      "/p/1": () => json(200, "exact, any method"),
    });
    expect(await bodyOf("/p/1")).toBe("exact, any method");
    expect(await bodyOf("/p/2")).toBe("pattern, GET");
    expect(await bodyOf("/p/2", { method: "PUT" })).toBe("pattern, any method");
  });

  it("matches the path alone and gives the query string to the route", async () => {
    fakeBackend({ "GET /cabins": (_init, _params, query) => json(200, query.get("sort")) });
    expect(await bodyOf("/cabins?page=2&sort=-price")).toBe("-price");
    expect(await bodyOf("/cabins")).toBeNull();
  });

  it("lists the queries sent to a path with one method", async () => {
    const fetchMock = fakeBackend({
      "/cabins": () => json(200, null),
      "/cabins/:id": () => json(200, null),
    });
    await fetch("/cabins?page=1");
    await fetch("/cabins?page=2", { method: "POST" });
    await fetch("/cabins/1?page=3");
    await fetch("/cabins");
    expect(queriesTo(fetchMock, "GET", "/cabins").map(String)).toEqual(["page=1", ""]);
  });
});
