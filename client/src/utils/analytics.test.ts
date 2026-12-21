import { describe, it, expect } from "vitest";
import { barWidth, formatMonthLong, formatMonthShort, formatPercent } from "./analytics";

describe("analytics utils", () => {
  it("formats months for axes and tooltips, leaving junk untouched", () => {
    expect(formatMonthShort("2026-09")).toMatch(/Sep/);
    expect(formatMonthShort("2026-09")).toMatch(/26/);
    expect(formatMonthLong("2027-01")).toMatch(/January 2027/);
    expect(formatMonthShort("not-a-month")).toBe("not-a-month");
  });

  it("formats percentages, never showing a non-zero share as 0%", () => {
    expect(formatPercent(1, 3)).toBe("33%");
    expect(formatPercent(1, 1000)).toBe("<1%");
    expect(formatPercent(0, 1000)).toBe("0%");
    expect(formatPercent(5, 0)).toBe("0%");
    expect(formatPercent(10, 10)).toBe("100%");
  });

  it("scales bars to the max with a visible minimum for non-zero values", () => {
    expect(barWidth(50, 100)).toBe(50);
    expect(barWidth(1, 10000)).toBe(2);
    expect(barWidth(0, 100)).toBe(0);
    expect(barWidth(10, 0)).toBe(0);
  });
});
