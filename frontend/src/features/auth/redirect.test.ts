import type { Location } from "react-router";
import { describe, expect, it } from "vitest";

import { redirectStateFor, redirectTarget } from "./redirect";

describe("redirectTarget", () => {
  it("returns the page the user was sent away from", () => {
    expect(redirectTarget({ from: "/cabins/3?tab=prices#top" })).toBe("/cabins/3?tab=prices#top");
  });

  it.each([
    ["no state", null],
    ["no from", {}],
    ["a non-string from", { from: 3 }],
    ["another site", { from: "https://evil.example/" }],
    ["a protocol-relative URL", { from: "//evil.example/" }],
    ["a relative path", { from: "cabins" }],
    ["a string state", "/cabins"],
  ])("goes home for %s", (_name, state) => {
    expect(redirectTarget(state)).toBe("/");
  });
});

describe("redirectStateFor", () => {
  it("keeps the path, query and hash", () => {
    const location: Location = {
      pathname: "/cabins/3",
      search: "?tab=prices",
      hash: "#top",
      state: null,
      key: "default",
      mask: undefined,
    };

    expect(redirectStateFor(location)).toEqual({ from: "/cabins/3?tab=prices#top" });
  });
});
