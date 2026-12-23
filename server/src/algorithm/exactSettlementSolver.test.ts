import { describe, it, expect } from "vitest";
import { MAX_EXACT_PEOPLE, solveSettlements } from "./exactSettlementSolver.js";
import { optimizeSettlements, type SettlementTransaction } from "./settlementOptimizer.js";
import type { MemberBalance } from "./balanceCalculator.js";

const people = (...amounts: number[]): MemberBalance[] =>
  amounts.map((balance, i) => ({ userId: `p${String(i).padStart(2, "0")}`, balance }));

function expectSettlesEveryone(balances: MemberBalance[], plan: SettlementTransaction[]) {
  const left = new Map(balances.map((b) => [b.userId, b.balance]));
  for (const tx of plan) {
    expect(tx.amount).toBeGreaterThan(0);
    // Money only ever moves from someone who owes to someone who's owed.
    expect(left.get(tx.from)).toBeLessThan(0);
    expect(left.get(tx.to)).toBeGreaterThan(0);
    left.set(tx.from, left.get(tx.from)! + tx.amount);
    left.set(tx.to, left.get(tx.to)! - tx.amount);
  }
  expect([...left.values()].every((v) => v === 0)).toBe(true);
}

/**
 * Independent check, sharing no idea with the solver: always settle the
 * first unsettled person against each possible counterparty in full, and
 * recurse. This is the textbook brute force for the fewest payments.
 */
function bruteForceMinimum(amounts: number[]): number {
  const debts = amounts.filter((a) => a !== 0);
  const settle = (start: number): number => {
    while (start < debts.length && debts[start] === 0) start++;
    if (start === debts.length) return 0;
    let fewest = Infinity;
    for (let i = start + 1; i < debts.length; i++) {
      if (debts[i] * debts[start] >= 0) continue;
      debts[i] += debts[start];
      fewest = Math.min(fewest, 1 + settle(start + 1));
      debts[i] -= debts[start];
    }
    return fewest;
  };
  return settle(0);
}

/** Small seeded generator, so a failure is reproducible. */
function seededRandom(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

function randomBalances(random: () => number, count: number, spread: number): MemberBalance[] {
  const amounts = Array.from({ length: count - 1 }, () => Math.floor(random() * (2 * spread + 1)) - spread);
  return people(...amounts, -amounts.reduce((s, a) => s + a, 0));
}

describe("solveSettlements", () => {
  it("beats greedy when people split into separate groups that cancel out", () => {
    // {+6, -3, -3} and {+5, -4, -1}: 2 + 2 payments. Greedy starts with
    // the biggest debtor (-4) paying the +6, and ends up needing 5.
    const balances = people(6, 5, -4, -3, -3, -1);
    expect(optimizeSettlements(balances)).toHaveLength(5);

    const solution = solveSettlements(balances);
    expect(solution).toMatchObject({ method: "exact", isMinimal: true, greedyTransactionCount: 5 });
    expect(solution.transactions).toHaveLength(4);
    expect(solution.groups.map((g) => [...g].sort()).sort()).toEqual([
      ["p00", "p03", "p04"],
      ["p01", "p02", "p05"],
    ]);
    expectSettlesEveryone(balances, solution.transactions);
  });

  it("keeps the greedy plan when it's already the fewest", () => {
    const balances: MemberBalance[] = [
      { userId: "A", balance: 500 },
      { userId: "B", balance: 100 },
      { userId: "C", balance: -300 },
      { userId: "D", balance: -300 },
    ];
    expect(solveSettlements(balances)).toEqual({
      transactions: optimizeSettlements(balances),
      method: "greedy",
      isMinimal: true,
      greedyTransactionCount: 3,
      groups: [["C", "A", "D", "B"]],
    });
  });

  it("matches brute force on 400 random groups", () => {
    const random = seededRandom(13);
    let beatGreedy = 0;
    for (let i = 0; i < 400; i++) {
      const balances = randomBalances(random, 2 + Math.floor(random() * 8), 8);
      const solution = solveSettlements(balances);
      const amounts = balances.map((b) => b.balance);

      expect(solution.transactions.length, `balances ${amounts}`).toBe(bruteForceMinimum(amounts));
      expect(solution.isMinimal).toBe(true);
      expectSettlesEveryone(balances, solution.transactions);

      // n people in g separate groups always means n - g payments.
      const unsettled = amounts.filter((a) => a !== 0).length;
      expect(solution.transactions).toHaveLength(unsettled - solution.groups.length);
      if (solution.method === "exact") beatGreedy++;
    }
    // Guards against the random cases being too easy to test anything.
    expect(beatGreedy).toBeGreaterThan(10);
  });

  it("leaves exactly one payment fewer after any suggested payment is made", () => {
    const balances = people(6, 5, -4, -3, -3, -1);
    const { transactions } = solveSettlements(balances);
    for (const paid of transactions) {
      const after = balances.map((b) => ({
        ...b,
        balance:
          b.balance + (b.userId === paid.from ? paid.amount : 0) - (b.userId === paid.to ? paid.amount : 0),
      }));
      expect(solveSettlements(after).transactions).toHaveLength(transactions.length - 1);
    }
  });

  it("gives the same plan whatever order members are listed in", () => {
    const balances = people(6, 5, -4, -3, -3, -1);
    expect(solveSettlements([...balances].reverse())).toEqual(solveSettlements(balances));
  });

  it("doesn't modify its input", () => {
    const balances = people(6, 5, -4, -3, -3, -1);
    const copy = structuredClone(balances);
    solveSettlements(balances);
    expect(balances).toEqual(copy);
  });

  it("handles nobody, and everybody already settled", () => {
    const empty = { transactions: [], method: "greedy", isMinimal: true, greedyTransactionCount: 0, groups: [] };
    expect(solveSettlements([])).toEqual(empty);
    expect(solveSettlements(people(0, 0, 0))).toEqual(empty);
  });

  it("rejects balances that don't net to zero", () => {
    expect(() => solveSettlements(people(5, -3))).toThrow(/net to zero/);
  });

  it("stays exact at the size limit", () => {
    // Powers of two: no subset cancels early, so the whole search runs.
    const amounts = Array.from({ length: MAX_EXACT_PEOPLE - 1 }, (_, i) => 2 ** i);
    const balances = people(...amounts, -amounts.reduce((s, a) => s + a, 0));
    const mixed = people(...amounts.slice(0, -1), -(2 ** 20), 2 ** 20 - (2 ** (MAX_EXACT_PEOPLE - 2) - 1));
    for (const input of [balances, mixed]) {
      const solution = solveSettlements(input);
      expect(solution.isMinimal).toBe(true);
      expect(solution.transactions).toHaveLength(MAX_EXACT_PEOPLE - 1);
    }
  });

  it("past the limit, returns a valid plan no worse than greedy without claiming it's minimal", () => {
    const random = seededRandom(7);
    let unproven = 0;
    for (let i = 0; i < 20; i++) {
      const balances = randomBalances(random, 40, 1_000_000);
      const solution = solveSettlements(balances);
      expectSettlesEveryone(balances, solution.transactions);
      expect(solution.transactions.length).toBeLessThanOrEqual(solution.greedyTransactionCount);
      if (!solution.isMinimal) unproven++;
    }
    expect(unproven).toBe(20);
  });

  it("solves a big group exactly when exact pairs bring it under the limit", () => {
    const pairs = Array.from({ length: 20 }, (_, i) => [1000 + i, -(1000 + i)]).flat();
    const balances = people(...pairs, 6, 5, -4, -3, -3, -1);
    const solution = solveSettlements(balances);
    expect(solution.isMinimal).toBe(true);
    expect(solution.transactions).toHaveLength(20 + 4);
  });
});
