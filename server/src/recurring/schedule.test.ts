import { describe, it, expect } from "vitest";
import { nextOccurrence, occurrenceDate, shiftDays, todayInTimeZone } from "./schedule.js";

describe("occurrenceDate", () => {
  it("adds whole weeks, honouring the interval", () => {
    expect(occurrenceDate("2026-12-28", "weekly", 1, 1)).toBe("2027-01-04");
    expect(occurrenceDate("2026-12-28", "weekly", 2, 3)).toBe("2027-02-08");
  });

  it("clamps a monthly 31st to short months, then returns to the 31st", () => {
    const dates = [0, 1, 2, 3].map((n) => occurrenceDate("2026-01-31", "monthly", 1, n));
    expect(dates).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("handles leap years for a Feb 29 start", () => {
    expect(occurrenceDate("2028-02-29", "monthly", 1, 12)).toBe("2029-02-28");
    expect(occurrenceDate("2028-02-29", "yearly", 1, 1)).toBe("2029-02-28");
    expect(occurrenceDate("2028-02-29", "yearly", 1, 4)).toBe("2032-02-29");
  });

  it("crosses year boundaries with multi-month intervals", () => {
    expect(occurrenceDate("2026-11-15", "monthly", 3, 1)).toBe("2027-02-15");
    expect(occurrenceDate("2026-11-15", "monthly", 3, 5)).toBe("2028-02-15");
  });
});

describe("nextOccurrence", () => {
  const schedule = { startDate: "2026-01-10", frequency: "monthly" as const, interval: 1, endDate: "2026-03-10" };

  it("returns the next date until the end date, inclusive", () => {
    expect(nextOccurrence(schedule, 0)).toBe("2026-01-10");
    expect(nextOccurrence(schedule, 2)).toBe("2026-03-10");
  });

  it("returns null once the schedule is over", () => {
    expect(nextOccurrence(schedule, 3)).toBeNull();
  });

  it("never ends without an end date", () => {
    expect(nextOccurrence({ ...schedule, endDate: null }, 120)).toBe("2036-01-10");
  });
});

describe("todayInTimeZone", () => {
  it("uses the given zone's calendar, not UTC's", () => {
    // 20:00 UTC on Dec 21 is already 01:30 on Dec 22 in India.
    const now = new Date("2026-12-21T20:00:00Z");
    expect(todayInTimeZone("Asia/Kolkata", now)).toBe("2026-12-22");
    expect(todayInTimeZone("UTC", now)).toBe("2026-12-21");
  });
});

describe("shiftDays", () => {
  it("moves across month and year ends", () => {
    expect(shiftDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});
