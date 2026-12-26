// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { useBookingDraft } from "./useBookingDraft";

const FULL = "check_in=2027-01-05&check_out=2027-01-08&num_guests=2&has_breakfast=true";

function renderDraft(search: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[`/properties/1/bookings/new?${search}`]}>
      {children}
    </MemoryRouter>
  );
  return renderHook(
    () => {
      const [draft, setDraft] = useBookingDraft();
      return { draft, setDraft, search: new URLSearchParams(useLocation().search) };
    },
    { wrapper },
  );
}

describe("useBookingDraft", () => {
  it("reads the draft from the URL", () => {
    const { result } = renderDraft(`${FULL}&cabin_id=3&guest_id=9`);

    expect(result.current.draft).toEqual({
      check_in: "2027-01-05",
      check_out: "2027-01-08",
      num_guests: 2,
      has_breakfast: true,
      cabin_id: 3,
      guest_id: 9,
    });
  });

  it("reads has_breakfast=false as false (z.coerce.boolean would say true)", () => {
    const { result } = renderDraft("has_breakfast=false");

    expect(result.current.draft.has_breakfast).toBe(false);
  });

  it("falls back to the defaults for a hand-edited URL", () => {
    const { result } = renderDraft(
      "check_in=2027-13-45&check_out=soon&num_guests=0&has_breakfast=yes&cabin_id=abc&guest_id=-2",
    );

    expect(result.current.draft).toEqual({
      check_in: undefined,
      check_out: undefined,
      num_guests: 1,
      has_breakfast: false,
      cabin_id: undefined,
      guest_id: undefined,
    });
  });

  it.each([
    ["check_in", { check_in: "2027-01-06" }],
    ["check_out", { check_out: "2027-01-09" }],
    ["num_guests", { num_guests: 3 }],
  ])("changing %s clears the cabin and keeps the guest", (_, change) => {
    const { result } = renderDraft(`${FULL}&cabin_id=3&guest_id=9`);

    act(() => result.current.setDraft(change));

    expect(result.current.search.has("cabin_id")).toBe(false);
    expect(result.current.draft.cabin_id).toBeUndefined();
    expect(result.current.draft.guest_id).toBe(9);
  });

  it("changing breakfast keeps the cabin: only the price changes", () => {
    const { result } = renderDraft(`${FULL}&cabin_id=3&guest_id=9`);

    act(() => result.current.setDraft({ has_breakfast: false }));

    expect(result.current.draft).toMatchObject({ has_breakfast: false, cabin_id: 3, guest_id: 9 });
  });

  it("never writes a page into the URL", () => {
    // useListParams resets paging on every change; the draft has no page.
    const { result } = renderDraft(FULL);

    act(() => result.current.setDraft({ check_in: "2027-01-06" }));
    act(() => result.current.setDraft({ cabin_id: 5 }));
    act(() => result.current.setDraft({ guest_id: 9 }));

    expect(result.current.search.has("page")).toBe(false);
    expect([...result.current.search.keys()].sort()).toEqual([
      "cabin_id",
      "check_in",
      "check_out",
      "guest_id",
      "has_breakfast",
      "num_guests",
    ]);
  });

  it("keeps the cabin when a stay field is set to the value it already has", () => {
    const { result } = renderDraft(`${FULL}&cabin_id=3`);

    act(() => result.current.setDraft({ num_guests: 2 }));

    expect(result.current.draft.cabin_id).toBe(3);
  });

  it("choosing a cabin keeps the dates", () => {
    const { result } = renderDraft(FULL);

    act(() => result.current.setDraft({ cabin_id: 5 }));

    expect(result.current.draft).toMatchObject({
      check_in: "2027-01-05",
      check_out: "2027-01-08",
      cabin_id: 5,
    });
  });

  it("new dates and a cabin in one change keep that cabin", () => {
    const { result } = renderDraft(`${FULL}&cabin_id=3`);

    act(() => result.current.setDraft({ check_in: "2027-01-06", cabin_id: 7 }));

    expect(result.current.draft.cabin_id).toBe(7);
  });
});
