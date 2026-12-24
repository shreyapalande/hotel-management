// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import type { z } from "zod";

import { toQueryString } from "../api/client";
import type { CabinListQuery, GuestListQuery } from "../api/types";
import { cabinListSchema } from "../features/cabins/schemas";
import { guestListSchema } from "../features/guests/schemas";
import { useListParams } from "./useListParams";

/** The hook at `url`, plus the router's location, to read the URL it writes. */
function renderAt<T extends object>(schema: z.ZodType<T>, url: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  );
  const { result } = renderHook(
    () => {
      const [params, setParams] = useListParams(schema);
      return { params, setParams, location: useLocation() };
    },
    { wrapper },
  );
  return result;
}

/** The current URL's query, as an object, for easy comparison. */
function queryOf(search: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(search));
}

describe("useListParams", () => {
  it("falls back to defaults for invalid values", () => {
    const result = renderAt(cabinListSchema, "/cabins?page=abc&sort=hack");

    expect(result.current.params).toEqual({ page: 1, sort: "name", status: "active" });
  });

  it("reads has_discount=false as false, not true", () => {
    const result = renderAt(cabinListSchema, "/cabins?has_discount=false");

    expect(result.current.params.has_discount).toBe(false);
  });

  it("resets the page when a filter changes", () => {
    const result = renderAt(cabinListSchema, "/cabins?page=3&status=archived");

    act(() => result.current.setParams({ status: "all" }));

    expect(queryOf(result.current.location.search)).toEqual({ status: "all" });
    expect(result.current.params.page).toBe(1);
  });

  it("keeps the filters when only the page changes", () => {
    const result = renderAt(cabinListSchema, "/cabins?page=2&status=archived&has_discount=true");

    act(() => result.current.setParams({ page: 3 }));

    expect(queryOf(result.current.location.search)).toEqual({
      page: "3",
      status: "archived",
      has_discount: "true",
    });
  });

  it("removes q from the URL when the search is emptied", () => {
    const result = renderAt(guestListSchema, "/guests?q=ann&page=2&sort=-name");

    act(() => result.current.setParams({ q: "" }));

    expect(queryOf(result.current.location.search)).toEqual({ sort: "-name" });
    expect(result.current.params.q).toBeUndefined();
  });
});

describe("toQueryString", () => {
  it("leaves out undefined, null and empty values but keeps false", () => {
    expect(toQueryString({ page: 2, q: "", status: undefined, x: null, has_discount: false })).toBe(
      "?page=2&has_discount=false",
    );
    expect(toQueryString({ q: undefined })).toBe("");
  });
});

// Compile-time only: the URL schemas must fit the backend's list parameters,
// so tsc fails if, say, a sort is added here that the backend doesn't know.
export const fitsCabinQuery = (p: z.infer<typeof cabinListSchema>): CabinListQuery => p;
export const fitsGuestQuery = (p: z.infer<typeof guestListSchema>): GuestListQuery => p;
