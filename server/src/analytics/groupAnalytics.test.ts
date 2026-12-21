import { describe, it, expect } from "vitest";
import {
  computeGroupAnalytics,
  UNCATEGORIZED,
  type AnalyticsExpenseInput,
} from "./groupAnalytics.js";
import { calculateBalances } from "../algorithm/balanceCalculator.js";

let seq = 0;
function expense(
  partial: Partial<AnalyticsExpenseInput> & Pick<AnalyticsExpenseInput, "amount" | "paidBy">,
): AnalyticsExpenseInput {
  seq += 1;
  return {
    id: `e${seq}`,
    description: `Expense ${seq}`,
    date: "2026-09-10",
    category: null,
    participants: [],
    ...partial,
  };
}

describe("computeGroupAnalytics", () => {
  it("returns zeroed totals and empty series for a group with no activity", () => {
    const a = computeGroupAnalytics({ memberIds: ["A", "B"], expenses: [], settlements: [] });
    expect(a.totals).toEqual({
      totalSpent: 0,
      expenseCount: 0,
      averageExpense: 0,
      largestExpense: null,
      firstExpenseDate: null,
      lastExpenseDate: null,
      totalSettled: 0,
      settlementCount: 0,
      outstanding: 0,
    });
    expect(a.byMonth).toEqual([]);
    expect(a.byCategory).toEqual([]);
    expect(a.byMember.map((m) => m.userId).sort()).toEqual(["A", "B"]);
    expect(a.byMember.every((m) => m.paid === 0 && m.share === 0 && m.balance === 0)).toBe(true);
  });

  it("computes totals, average (rounded), largest and date range", () => {
    const a = computeGroupAnalytics({
      memberIds: ["A", "B"],
      expenses: [
        expense({ amount: 1000, paidBy: "A", date: "2026-09-05", description: "Taxi" }),
        expense({ amount: 2001, paidBy: "B", date: "2026-08-20", description: "Hotel" }),
        expense({ amount: 500, paidBy: "A", date: "2026-10-01" }),
      ],
      settlements: [],
    });
    expect(a.totals.totalSpent).toBe(3501);
    expect(a.totals.expenseCount).toBe(3);
    expect(a.totals.averageExpense).toBe(1167); // 1167.0 -> 1167
    expect(a.totals.largestExpense).toMatchObject({ description: "Hotel", amount: 2001 });
    expect(a.totals.firstExpenseDate).toBe("2026-08-20");
    expect(a.totals.lastExpenseDate).toBe("2026-10-01");
  });

  it("breaks a tie for largest expense by the earlier date", () => {
    const a = computeGroupAnalytics({
      memberIds: ["A"],
      expenses: [
        expense({ amount: 900, paidBy: "A", date: "2026-09-12", description: "Later" }),
        expense({ amount: 900, paidBy: "A", date: "2026-09-01", description: "Earlier" }),
      ],
      settlements: [],
    });
    expect(a.totals.largestExpense?.description).toBe("Earlier");
  });

  it("builds a contiguous month series, filling empty months with zero and crossing a year", () => {
    const a = computeGroupAnalytics({
      memberIds: ["A"],
      expenses: [
        expense({ amount: 100, paidBy: "A", date: "2026-11-03" }),
        expense({ amount: 200, paidBy: "A", date: "2026-11-28" }),
        expense({ amount: 300, paidBy: "A", date: "2027-02-14" }),
      ],
      settlements: [],
    });
    expect(a.byMonth).toEqual([
      { month: "2026-11", total: 300, count: 2 },
      { month: "2026-12", total: 0, count: 0 },
      { month: "2027-01", total: 0, count: 0 },
      { month: "2027-02", total: 300, count: 1 },
    ]);
  });

  it("groups categories case-insensitively, labels with the most-used spelling, sorts biggest first", () => {
    const a = computeGroupAnalytics({
      memberIds: ["A"],
      expenses: [
        expense({ amount: 100, paidBy: "A", category: "food" }),
        expense({ amount: 200, paidBy: "A", category: "Food" }),
        expense({ amount: 300, paidBy: "A", category: " Food " }),
        expense({ amount: 1000, paidBy: "A", category: "Travel" }),
        expense({ amount: 50, paidBy: "A", category: null }),
        expense({ amount: 25, paidBy: "A", category: "   " }),
      ],
      settlements: [],
    });
    expect(a.byCategory).toEqual([
      { category: "Travel", total: 1000, count: 1 },
      { category: "Food", total: 600, count: 3 },
      { category: UNCATEGORIZED, total: 75, count: 2 },
    ]);
  });

  it("keeps a real category literally named 'uncategorized' apart from blank ones", () => {
    const a = computeGroupAnalytics({
      memberIds: ["A"],
      expenses: [
        expense({ amount: 100, paidBy: "A", category: "uncategorized" }),
        expense({ amount: 200, paidBy: "A", category: null }),
      ],
      settlements: [],
    });
    expect(a.byCategory).toHaveLength(2);
  });

  it("tracks paid vs share per member, and settlements, with outstanding = sum of positive balances", () => {
    const a = computeGroupAnalytics({
      memberIds: ["A", "B", "C"],
      expenses: [
        expense({
          amount: 900,
          paidBy: "A",
          participants: [
            { userId: "A", amount: 300 },
            { userId: "B", amount: 300 },
            { userId: "C", amount: 300 },
          ],
        }),
      ],
      settlements: [{ fromUserId: "B", toUserId: "A", amount: 300 }],
    });
    const byId = Object.fromEntries(a.byMember.map((m) => [m.userId, m]));
    expect(byId.A).toMatchObject({
      paid: 900,
      share: 300,
      settledIn: 300,
      settledOut: 0,
      balance: 300,
    });
    expect(byId.B).toMatchObject({ paid: 0, share: 300, settledOut: 300, balance: 0 });
    expect(byId.C).toMatchObject({ paid: 0, share: 300, balance: -300 });
    expect(a.totals.totalSettled).toBe(300);
    expect(a.totals.settlementCount).toBe(1);
    expect(a.totals.outstanding).toBe(300);
    expect(a.byMember[0].userId).toBe("A"); // biggest payer first
  });

  it("includes people who appear in history but are no longer members", () => {
    const a = computeGroupAnalytics({
      memberIds: ["A"],
      expenses: [
        expense({
          amount: 400,
          paidBy: "GONE",
          participants: [
            { userId: "A", amount: 200 },
            { userId: "GONE", amount: 200 },
          ],
        }),
      ],
      settlements: [],
    });
    expect(a.byMember.find((m) => m.userId === "GONE")).toMatchObject({ paid: 400, balance: 200 });
  });

  it("agrees with the balance engine on every member's balance", () => {
    const expenses = [
      expense({
        amount: 1001,
        paidBy: "A",
        participants: [
          { userId: "A", amount: 334 },
          { userId: "B", amount: 334 },
          { userId: "C", amount: 333 },
        ],
      }),
      expense({
        amount: 750,
        paidBy: "C",
        participants: [
          { userId: "B", amount: 500 },
          { userId: "C", amount: 250 },
        ],
      }),
    ];
    const settlements = [{ fromUserId: "B", toUserId: "A", amount: 200 }];
    const a = computeGroupAnalytics({ memberIds: ["A", "B", "C"], expenses, settlements });
    const balances = calculateBalances({ memberIds: ["A", "B", "C"], expenses, settlements });
    for (const b of balances) {
      expect(a.byMember.find((m) => m.userId === b.userId)?.balance).toBe(b.balance);
    }
    expect(a.byMember.reduce((sum, m) => sum + m.balance, 0)).toBe(0);
  });
});
