import { describe, expect, it } from "vitest";

import { ApiError } from "./client";
import { makeQueryClient, shouldRetry } from "./queryClient";

describe("shouldRetry", () => {
  it.each([400, 401, 403, 404, 409, 422])("never retries a %i", (status) => {
    expect(shouldRetry(0, new ApiError(status, "X", "x"))).toBe(false);
  });

  it.each([
    ["a 503", new ApiError(503, "HTTP_503", "x")],
    ["a network error", new TypeError("Failed to fetch")],
  ])("retries %s 3 times", (_name, error) => {
    expect([0, 1, 2, 3].map((count) => shouldRetry(count, error))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it("is the query client's default", () => {
    expect(makeQueryClient().getDefaultOptions().queries?.retry).toBe(shouldRetry);
  });
});
