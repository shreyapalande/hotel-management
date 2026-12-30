import { describe, expect, it } from "vitest";

import { formatHotelTime } from "./formatTimestamp";

// Newer browsers put a narrow no-break space before PM.
const plain = (text: string) => text.replace(/\s/g, " ");

describe("formatHotelTime", () => {
  // These tests run in New York time, where this moment is 7:30 PM the day before.
  it.each([
    ["Europe/London", "Jan 6, 2027, 12:30 AM"],
    ["Pacific/Auckland", "Jan 6, 2027, 1:30 PM"],
  ])("uses the hotel's clock and date in %s", (timeZone, expected) => {
    expect(plain(formatHotelTime("2027-01-06T00:30:00Z", timeZone))).toBe(expected);
  });

  it("falls back to UTC, and says so, for a timezone the browser doesn't know", () => {
    expect(plain(formatHotelTime("2027-01-06T00:30:00Z", "Mars/Olympus"))).toBe(
      "Jan 6, 2027, 12:30 AM UTC",
    );
  });
});
