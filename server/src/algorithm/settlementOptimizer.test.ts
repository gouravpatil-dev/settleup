import { describe, it, expect } from "vitest";
import { optimizeSettlements, optimizeSettlementsWithSteps, type SettlementTransaction } from "./settlementOptimizer.js";
import type { MemberBalance } from "./balanceCalculator.js";

/** Applies a settlement plan to a set of balances and returns the result. */
function applyPlan(balances: MemberBalance[], plan: SettlementTransaction[]): Map<string, number> {
  const result = new Map(balances.map((b) => [b.userId, b.balance]));
  for (const tx of plan) {
    result.set(tx.from, (result.get(tx.from) ?? 0) + tx.amount);
    result.set(tx.to, (result.get(tx.to) ?? 0) - tx.amount);
  }
  return result;
}

/** Runs every invariant the spec requires against a balances/plan pair. */
function assertInvariants(balances: MemberBalance[], plan: SettlementTransaction[]) {
  const totalPositive = balances.filter((b) => b.balance > 0).reduce((s, b) => s + b.balance, 0);
  const totalOutgoing = plan.reduce((s, tx) => s + tx.amount, 0);

  // 1 & 2: total outgoing === total incoming === total positive balance
  expect(totalOutgoing).toBe(totalPositive);

  // 3: applying settlements zeroes out every balance
  const finalBalances = applyPlan(balances, plan);
  for (const balance of finalBalances.values()) {
    expect(balance).toBe(0);
  }

  // 4: no settlement has amount <= 0
  for (const tx of plan) {
    expect(tx.amount).toBeGreaterThan(0);
  }

  // 5: no one pays themselves
  for (const tx of plan) {
    expect(tx.from).not.toBe(tx.to);
  }
}

describe("optimizeSettlementsWithSteps", () => {
  it("produces the same transactions as optimizeSettlements", () => {
    const balances: MemberBalance[] = [
      { userId: "A", balance: 500 },
      { userId: "B", balance: 100 },
      { userId: "C", balance: -300 },
      { userId: "D", balance: -300 },
    ];
    const { transactions } = optimizeSettlementsWithSteps(balances);
    expect(transactions).toEqual(optimizeSettlements(balances));
  });

  it("numbers steps sequentially starting at 1", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 300 },
      { userId: "b", balance: -100 },
      { userId: "c", balance: -200 },
    ];
    const { steps } = optimizeSettlementsWithSteps(balances);
    expect(steps.map((s) => s.step)).toEqual([1, 2]);
  });

  it("tracks correct running remaining balances across multiple steps", () => {
    // A +500, B +100, C -300, D -300 (the spec's worked example)
    const balances: MemberBalance[] = [
      { userId: "A", balance: 500 },
      { userId: "B", balance: 100 },
      { userId: "C", balance: -300 },
      { userId: "D", balance: -300 },
    ];
    const { steps } = optimizeSettlementsWithSteps(balances);

    // Step 1: C -> A 300. A was owed 500, now owed 200. C owed 300, now owes 0.
    expect(steps[0]).toMatchObject({
      from: "C",
      to: "A",
      amount: 300,
      creditorRemainingBefore: 500,
      creditorRemainingAfter: 200,
      debtorRemainingBefore: 300,
      debtorRemainingAfter: 0,
    });
    // Step 2: D -> A 200. A was owed 200, now owed 0. D owed 300, now owes 100.
    expect(steps[1]).toMatchObject({
      from: "D",
      to: "A",
      amount: 200,
      creditorRemainingBefore: 200,
      creditorRemainingAfter: 0,
      debtorRemainingBefore: 300,
      debtorRemainingAfter: 100,
    });
    // Step 3: D -> B 100. B was owed 100, now owed 0. D owed 100, now owes 0.
    expect(steps[2]).toMatchObject({
      from: "D",
      to: "B",
      amount: 100,
      creditorRemainingBefore: 100,
      creditorRemainingAfter: 0,
      debtorRemainingBefore: 100,
      debtorRemainingAfter: 0,
    });
  });

  it("every step's remaining-after equals remaining-before minus the transaction amount", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 400 },
      { userId: "b", balance: 250 },
      { userId: "c", balance: 150 },
      { userId: "d", balance: -300 },
      { userId: "e", balance: -300 },
      { userId: "f", balance: -200 },
    ];
    const { steps } = optimizeSettlementsWithSteps(balances);
    for (const step of steps) {
      expect(step.creditorRemainingAfter).toBe(step.creditorRemainingBefore - step.amount);
      expect(step.debtorRemainingAfter).toBe(step.debtorRemainingBefore - step.amount);
    }
  });

  it("returns no steps for an already-settled (all-zero) balance set", () => {
    const { steps, transactions } = optimizeSettlementsWithSteps([
      { userId: "a", balance: 0 },
      { userId: "b", balance: 0 },
    ]);
    expect(steps).toEqual([]);
    expect(transactions).toEqual([]);
  });
});

describe("optimizeSettlements", () => {
  it("matches the worked example from the spec exactly", () => {
    // A +500, B +100, C -300, D -300
    const balances: MemberBalance[] = [
      { userId: "A", balance: 500 },
      { userId: "B", balance: 100 },
      { userId: "C", balance: -300 },
      { userId: "D", balance: -300 },
    ];

    const plan = optimizeSettlements(balances);

    expect(plan).toEqual([
      { from: "C", to: "A", amount: 300 },
      { from: "D", to: "A", amount: 200 },
      { from: "D", to: "B", amount: 100 },
    ]);
    assertInvariants(balances, plan);
  });

  it("handles a single creditor and single debtor", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 500 },
      { userId: "b", balance: -500 },
    ];
    const plan = optimizeSettlements(balances);
    expect(plan).toEqual([{ from: "b", to: "a", amount: 500 }]);
    assertInvariants(balances, plan);
  });

  it("handles multiple creditors and a single debtor", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 300 },
      { userId: "b", balance: 200 },
      { userId: "c", balance: -500 },
    ];
    const plan = optimizeSettlements(balances);
    expect(plan).toHaveLength(2);
    assertInvariants(balances, plan);
  });

  it("handles a single creditor and multiple debtors", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 500 },
      { userId: "b", balance: -300 },
      { userId: "c", balance: -200 },
    ];
    const plan = optimizeSettlements(balances);
    expect(plan).toHaveLength(2);
    assertInvariants(balances, plan);
  });

  it("handles multiple creditors and multiple debtors", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 400 },
      { userId: "b", balance: 250 },
      { userId: "c", balance: 150 },
      { userId: "d", balance: -300 },
      { userId: "e", balance: -300 },
      { userId: "f", balance: -200 },
    ];
    const plan = optimizeSettlements(balances);
    assertInvariants(balances, plan);
  });

  it("produces no transactions on exact pairwise cancellation with zero balances present", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 0 },
      { userId: "b", balance: 0 },
    ];
    const plan = optimizeSettlements(balances);
    expect(plan).toEqual([]);
  });

  it("ignores members who are already settled (zero balance)", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 500 },
      { userId: "b", balance: -500 },
      { userId: "settled", balance: 0 },
    ];
    const plan = optimizeSettlements(balances);
    expect(plan.some((tx) => tx.from === "settled" || tx.to === "settled")).toBe(false);
    assertInvariants(balances, plan);
  });

  it("handles duplicate balance amounts deterministically", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 200 },
      { userId: "b", balance: 200 },
      { userId: "c", balance: -200 },
      { userId: "d", balance: -200 },
    ];
    const planA = optimizeSettlements(balances);
    const planB = optimizeSettlements(balances);
    expect(planA).toEqual(planB); // same input -> same output every time
    assertInvariants(balances, planA);
  });

  it("handles many members without breaking any invariant", () => {
    // 15 creditors, 15 debtors, uneven amounts that still net to zero.
    const balances: MemberBalance[] = [];
    let runningTotal = 0;
    for (let i = 0; i < 15; i++) {
      const amount = 100 + i * 7;
      balances.push({ userId: `creditor-${i}`, balance: amount });
      runningTotal += amount;
    }
    // Distribute the exact runningTotal across 15 debtors so it nets to zero.
    const base = Math.floor(runningTotal / 15);
    const remainder = runningTotal - base * 15;
    for (let i = 0; i < 15; i++) {
      const amount = base + (i < remainder ? 1 : 0);
      balances.push({ userId: `debtor-${i}`, balance: -amount });
    }

    const plan = optimizeSettlements(balances);
    assertInvariants(balances, plan);
  });

  it("rejects balances that don't net to zero", () => {
    const balances: MemberBalance[] = [
      { userId: "a", balance: 500 },
      { userId: "b", balance: -300 }, // doesn't cancel out
    ];
    expect(() => optimizeSettlements(balances)).toThrow();
  });

  it("returns an empty plan for an empty balance list", () => {
    expect(optimizeSettlements([])).toEqual([]);
  });
});
