import { describe, it, expect } from "vitest";
import { MAX_CONSTRAINED_PEOPLE, solveWithRules, type BlockedPair } from "./constrainedSettlementSolver.js";
import { solveSettlements } from "./exactSettlementSolver.js";
import type { SettlementTransaction } from "./settlementOptimizer.js";
import type { MemberBalance } from "./balanceCalculator.js";

const id = (i: number) => `p${String(i).padStart(2, "0")}`;
const people = (...amounts: number[]): MemberBalance[] =>
  amounts.map((balance, i) => ({ userId: id(i), balance }));

const breaks = (tx: SettlementTransaction, rules: BlockedPair[]) =>
  rules.some(([a, b]) => (tx.from === a && tx.to === b) || (tx.from === b && tx.to === a));

function expectSettlesEveryone(balances: MemberBalance[], plan: SettlementTransaction[]) {
  const left = new Map(balances.map((b) => [b.userId, b.balance]));
  for (const tx of plan) {
    expect(tx.amount).toBeGreaterThan(0);
    // Nobody passes on someone else's money.
    expect(left.get(tx.from)).toBeLessThan(0);
    expect(left.get(tx.to)).toBeGreaterThan(0);
    left.set(tx.from, left.get(tx.from)! + tx.amount);
    left.set(tx.to, left.get(tx.to)! - tx.amount);
  }
  expect([...left.values()].every((v) => v === 0)).toBe(true);
}

/**
 * Independent check: tries every set of debtor-creditor links, fewest
 * first, and asks whether money can flow along exactly those links.
 * A set of links works when no group of debtors owes more than the
 * creditors they're linked to are owed (Hall's condition).
 * Returns null when the rules can't be followed at all.
 */
function bruteForceMinimum(balances: MemberBalance[], rules: BlockedPair[]): number | null {
  const debtors = balances.filter((b) => b.balance < 0);
  const creditors = balances.filter((b) => b.balance > 0);
  const links = debtors.flatMap((d, i) =>
    creditors.flatMap((c, j) =>
      breaks({ from: d.userId, to: c.userId, amount: 1 }, rules) ? [] : [[i, j] as const]
    )
  );
  const works = (chosen: number) => {
    for (let group = 1; group < 1 << debtors.length; group++) {
      const reach = new Set<number>();
      links.forEach(([i, j], k) => {
        if (chosen & (1 << k) && group & (1 << i)) reach.add(j);
      });
      const owes = debtors.reduce((s, d, i) => (group & (1 << i) ? s - d.balance : s), 0);
      if (owes > [...reach].reduce((s, j) => s + creditors[j].balance, 0)) return false;
    }
    return true;
  };
  const countBits = (n: number) => n.toString(2).replaceAll("0", "").length;
  let fewest: number | null = null;
  for (let chosen = 0; chosen < 1 << links.length; chosen++) {
    const count = countBits(chosen);
    if ((fewest === null || count < fewest) && works(chosen)) fewest = count;
  }
  return fewest;
}

function seededRandom(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

function randomCase(random: () => number, count: number, spread: number, blockChance: number) {
  const amounts = Array.from({ length: count - 1 }, () => Math.floor(random() * (2 * spread + 1)) - spread);
  const balances = people(...amounts, -amounts.reduce((s, a) => s + a, 0));
  const rules: BlockedPair[] = [];
  for (let a = 0; a < count; a++) {
    for (let b = a + 1; b < count; b++) if (random() < blockChance) rules.push([id(b), id(a)]);
  }
  return { balances, rules };
}

describe("solveWithRules", () => {
  it("is the ordinary solver when there are no rules, or none that matter", () => {
    const balances = people(6, 5, -4, -3, -3, -1);
    const plain = solveSettlements(balances);
    const expected = { ...plain, changedByRules: false, unrestrictedTransactionCount: 4, ruleBreaking: [] };
    expect(solveWithRules(balances, [])).toEqual(expected);
    // Two people who are both owed money would never pay each other.
    expect(solveWithRules(balances, [[id(0), id(1)]])).toEqual(expected);
  });

  it("routes around a blocked pair at no extra cost when it can", () => {
    // Without rules: p02 pays p00, p03 pays p01.
    const balances = people(500, 500, -500, -500);
    const solution = solveWithRules(balances, [[id(0), id(2)]]);
    expect(solution).toMatchObject({
      changedByRules: true,
      unrestrictedTransactionCount: 2,
      isMinimal: true,
      ruleBreaking: [],
    });
    expect(solution.transactions).toEqual([
      { from: id(2), to: id(1), amount: 500 },
      { from: id(3), to: id(0), amount: 500 },
    ]);
  });

  it("applies a rule in both directions", () => {
    const balances = people(500, 300, -500, -300);
    expect(solveWithRules(balances, [[id(2), id(0)]])).toEqual(solveWithRules(balances, [[id(0), id(2)]]));
  });

  it("finds a plan where always paying the biggest creditor gets stuck", () => {
    // p03 may only pay p00. If p02 pays p00 first, p03 has nobody left.
    const balances = people(5, 4, -5, -4);
    const rules: BlockedPair[] = [[id(3), id(1)]];
    const solution = solveWithRules(balances, rules);
    expectSettlesEveryone(balances, solution.transactions);
    expect(solution.ruleBreaking).toEqual([]);
    expect(solution.transactions).toHaveLength(3);
  });

  it("breaks a rule only when there's no other way, for the smallest amount", () => {
    // p02 owes 500 but may not pay p00, and p01 is only owed 200.
    const balances = people(600, 200, -500, -300);
    const solution = solveWithRules(balances, [[id(0), id(2)]]);
    expectSettlesEveryone(balances, solution.transactions);
    expect(solution.ruleBreaking).toEqual([{ from: id(2), to: id(0), amount: 300 }]);
    expect(solution.isMinimal).toBe(false);
  });

  it("matches brute force on 500 random groups with random rules", () => {
    const random = seededRandom(14);
    const seen = { changed: 0, impossible: 0, exact: 0 };
    for (let i = 0; i < 500; i++) {
      const { balances, rules } = randomCase(random, 3 + Math.floor(random() * 5), 6, 0.25);
      const label = JSON.stringify({ balances: balances.map((b) => b.balance), rules });
      const solution = solveWithRules(balances, rules);
      const fewest = bruteForceMinimum(balances, rules);

      expectSettlesEveryone(balances, solution.transactions);
      expect(solution.ruleBreaking, label).toEqual(solution.transactions.filter((tx) => breaks(tx, rules)));
      if (fewest === null) {
        seen.impossible++;
        expect(solution.ruleBreaking.length, label).toBeGreaterThan(0);
      } else {
        expect(solution.ruleBreaking, label).toEqual([]);
        expect(solution.transactions.length, label).toBe(fewest);
        expect(solution.isMinimal, label).toBe(true);
      }
      if (solution.changedByRules) seen.changed++;
      if (solution.changedByRules && solution.method === "exact") seen.exact++;
    }
    // Guards against the random cases being too easy to test anything.
    expect(seen.changed).toBeGreaterThan(100);
    expect(seen.impossible).toBeGreaterThan(30);
    expect(seen.exact).toBeGreaterThan(3);
  });

  it("past the size limit, still follows the rules but doesn't claim the fewest", () => {
    const random = seededRandom(3);
    for (let i = 0; i < 20; i++) {
      const { balances, rules } = randomCase(random, 40, 1_000_000, 0.2);
      const solution = solveWithRules(balances, rules);
      expectSettlesEveryone(balances, solution.transactions);
      expect(solution.ruleBreaking).toEqual([]);
      expect(solution.transactions.length).toBeLessThanOrEqual(39);
      expect(solution.isMinimal).toBe(false);
    }
  });

  it("gives the same plan whatever order members are listed in, and leaves its input alone", () => {
    const balances = people(6, 5, -4, -3, -3, -1);
    const copy = structuredClone(balances);
    const rules: BlockedPair[] = [[id(0), id(3)]];
    expect(solveWithRules([...balances].reverse(), rules)).toEqual(solveWithRules(balances, rules));
    expect(balances).toEqual(copy);
  });

  it("finishes at the size limit when nearly every subset has to be checked", () => {
    // Equal amounts make the most zero-sum subsets possible.
    const half = MAX_CONSTRAINED_PEOPLE / 2;
    const balances = people(...Array(half - 1).fill(1), 2, ...Array(half - 1).fill(-1), -2);
    const rules: BlockedPair[] = [[id(half - 1), id(MAX_CONSTRAINED_PEOPLE - 1)]];
    const solution = solveWithRules(balances, rules);
    expectSettlesEveryone(balances, solution.transactions);
    expect(solution).toMatchObject({ isMinimal: true, ruleBreaking: [] });
    expect(solution.transactions).toHaveLength(half + 1);
  });
});
