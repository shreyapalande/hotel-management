import { describe, expect, it } from "vitest";

import { currentStep, type BookingDraft } from "./bookingDraft";

const COMPLETE: BookingDraft = {
  check_in: "2027-01-05",
  check_out: "2027-01-08",
  num_guests: 2,
  has_breakfast: false,
  cabin_id: 3,
  guest_id: 9,
};

describe("currentStep", () => {
  it("is confirm when everything is chosen", () => {
    expect(currentStep(COMPLETE)).toBe("confirm");
  });

  it.each<[string, Partial<BookingDraft>]>([
    ["no check-in", { check_in: undefined }],
    ["no check-out", { check_out: undefined }],
    ["check-out on the check-in day", { check_out: "2027-01-05" }],
    ["check-out before check-in", { check_out: "2027-01-04" }],
  ])("is dates with %s, even with a cabin and guest", (_, change) => {
    expect(currentStep({ ...COMPLETE, ...change })).toBe("dates");
  });

  it("compares dates as dates across a month and a year", () => {
    // As strings, these sort correctly only because of the zero padding.
    expect(currentStep({ ...COMPLETE, check_in: "2026-12-31", check_out: "2027-01-01" })).toBe(
      "confirm",
    );
    expect(currentStep({ ...COMPLETE, check_in: "2027-01-31", check_out: "2027-02-01" })).toBe(
      "confirm",
    );
  });

  it("asks for the cabin before the guest, keeping a guest already chosen", () => {
    expect(currentStep({ ...COMPLETE, cabin_id: undefined })).toBe("cabin");
  });

  it("is guest once dates and cabin are chosen", () => {
    expect(currentStep({ ...COMPLETE, guest_id: undefined })).toBe("guest");
  });
});
