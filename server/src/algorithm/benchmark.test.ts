import { describe, it, expect } from "vitest";
import { sampleBalances, seededRandom } from "./benchmark.js";

describe("sampleBalances", () => {
  it.each([6, 10, 14, 18])("makes %i people who net to zero, with no two cancelling out", (people) => {
    const random = seededRandom(1);
    for (let i = 0; i < 20; i++) {
      const balances = sampleBalances(people, random);
      expect(balances).toHaveLength(people);
      expect(balances.reduce((sum, b) => sum + b.balance, 0)).toBe(0);
      expect(balances.every((b) => b.balance !== 0)).toBe(true);
      expect(new Set(balances.map((b) => Math.abs(b.balance))).size).toBe(people);
    }
  });

  it("gives the same groups for the same seed", () => {
    expect(sampleBalances(12, seededRandom(7))).toEqual(sampleBalances(12, seededRandom(7)));
  });
});
