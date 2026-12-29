import { describe, it, expect } from "vitest";
import { formatMicros, logTicks } from "./benchmark";

describe("formatMicros", () => {
  it.each([
    [0.8412, "0.84 µs"],
    [1, "1 µs"],
    [41.2, "41 µs"],
    [927.3, "930 µs"],
    [999.6, "1 ms"],
    [4231, "4.2 ms"],
    [100000, "100 ms"],
  ])("%d is shown as %s", (micros, text) => {
    expect(formatMicros(micros)).toBe(text);
  });
});

describe("logTicks", () => {
  it("covers the data with powers of ten", () => {
    expect(logTicks(0.4, 4231)).toEqual([0.1, 1, 10, 100, 1000, 10000]);
  });

  it("never collapses to a single tick", () => {
    expect(logTicks(10, 10)).toEqual([10, 100]);
  });
});
