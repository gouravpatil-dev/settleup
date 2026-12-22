import { describe, it, expect } from "vitest";
import { escapeCsvCell, formatAmount, slugify, toCsv } from "./csv.js";

describe("escapeCsvCell", () => {
  it("leaves plain text alone", () => {
    expect(escapeCsvCell("Dinner")).toBe("Dinner");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(escapeCsvCell("Rice, dal")).toBe('"Rice, dal"');
    expect(escapeCsvCell('The "big" one')).toBe('"The ""big"" one"');
    expect(escapeCsvCell("line\nbreak")).toBe('"line\nbreak"');
  });

  it("neutralises cells a spreadsheet would run as a formula", () => {
    expect(escapeCsvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(escapeCsvCell("+91 call")).toBe("'+91 call");
    expect(escapeCsvCell("-5")).toBe("'-5");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  });

  it("writes numbers as numbers and empties as nothing", () => {
    expect(escapeCsvCell(-5)).toBe("-5");
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
  });
});

describe("toCsv", () => {
  it("starts with a BOM and uses CRLF line endings", () => {
    expect(toCsv([["a", "b"], [1, 2]])).toBe("\uFEFFa,b\r\n1,2\r\n");
  });
});

describe("formatAmount", () => {
  it("writes paise as rupees with two decimals", () => {
    expect(formatAmount(123456)).toBe("1234.56");
    expect(formatAmount(5)).toBe("0.05");
    expect(formatAmount(100)).toBe("1.00");
    expect(formatAmount(-250)).toBe("-2.50");
  });
});

describe("slugify", () => {
  it("makes a filename-safe slug", () => {
    expect(slugify("Goa trip 2026!")).toBe("goa-trip-2026");
    expect(slugify("🏖️")).toBe("group");
  });
});
