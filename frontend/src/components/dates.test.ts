import { describe, expect, it } from "vitest";

import { addDays, formatDate, nightsBetween } from "./dates";

// The formatter is pinned to UTC, so the result can't depend on the machine's
// timezone. A local-time formatter would show "Jan 4, 2027" west of UTC.
describe("formatDate", () => {
  it.each([
    ["2027-01-05", "Jan 5, 2027"],
    ["2027-01-01", "Jan 1, 2027"],
    ["2026-12-31", "Dec 31, 2026"],
  ])("%s is %s", (iso, expected) => {
    expect(formatDate(iso)).toBe(expected);
  });
});

describe("addDays", () => {
  it.each([
    ["2027-01-05", 3, "2027-01-08"],
    ["2027-01-31", 1, "2027-02-01"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2028-02-28", 1, "2028-02-29"], // leap year
    ["2027-03-01", -1, "2027-02-28"],
    // Across New York's daylight-saving change (14 March 2027; the tests run in
    // New York, see vite.config.ts): local-time arithmetic lands a day short.
    ["2027-03-13", 2, "2027-03-15"],
  ])("%s + %i is %s", (iso, n, expected) => {
    expect(addDays(iso, n)).toBe(expected);
  });
});

describe("nightsBetween", () => {
  it.each([
    ["2027-01-05", "2027-01-08", 3],
    ["2027-01-31", "2027-02-01", 1],
    ["2027-03-13", "2027-03-16", 3], // across New York's daylight-saving change
    ["2027-01-08", "2027-01-05", -3],
  ])("%s to %s is %i", (checkIn, checkOut, expected) => {
    expect(nightsBetween(checkIn, checkOut)).toBe(expected);
  });
});
