import { describe, it, expect } from "vitest";
import { apportion } from "./split";
import { todayLocalIso, formatDate } from "./date";
import { formatCurrency, toMinorUnits } from "./currency";
import { initials, colorFor } from "./avatar";

describe("apportion (mirrors the server's largest-remainder split)", () => {
  it("splits evenly with leftover paise going to the earliest people", () => {
    expect(apportion(100000, [1, 1, 1])).toEqual([33334, 33333, 33333]);
  });

  it("always sums to exactly the total", () => {
    const parts = apportion(99999, [3, 7, 11, 13]);
    expect(parts.reduce((s, v) => s + v, 0)).toBe(99999);
  });

  it("handles weights like percentages and shares", () => {
    expect(apportion(1000, [50, 25, 25])).toEqual([500, 250, 250]);
    expect(apportion(900, [2, 1])).toEqual([600, 300]);
  });

  it("returns zeros for a zero total or zero weights", () => {
    expect(apportion(0, [1, 1])).toEqual([0, 0]);
    expect(apportion(500, [0, 0])).toEqual([0, 0]);
  });
});

describe("todayLocalIso", () => {
  it("uses the local calendar date, not UTC (regression: IST mornings showed yesterday)", () => {
    // 00:30 local time on 5 March. In UTC+5:30 that's still 4 March in UTC.
    const lateNight = new Date(2026, 2, 5, 0, 30);
    expect(todayLocalIso(lateNight)).toBe("2026-03-05");
  });
});

describe("formatDate", () => {
  it("formats ISO dates for display", () => {
    expect(formatDate("2026-03-14")).toBe("14 Mar 2026");
  });

  it("leaves unparseable values alone", () => {
    expect(formatDate("soon")).toBe("soon");
  });
});

describe("currency", () => {
  it("converts rupees to paise without float drift", () => {
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(toMinorUnits(0.1 + 0.2)).toBe(30);
  });

  it("formats paise as rupees", () => {
    expect(formatCurrency(123450)).toBe("₹1,234.50");
  });
});

describe("avatar helpers", () => {
  it("builds initials from first and last names", () => {
    expect(initials("Alice Rao")).toBe("AR");
    expect(initials("Madonna")).toBe("MA");
    expect(initials("  ")).toBe("?");
  });

  it("gives the same colour for the same seed", () => {
    expect(colorFor("abc")).toBe(colorFor("abc"));
  });
});
