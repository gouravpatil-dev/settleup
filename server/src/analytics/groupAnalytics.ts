/**
 * Phase 10: group spending analytics.
 *
 * A pure function over plain data (no Express, no DB), in the same style
 * as the balance engine and the optimizer, so every number on the
 * analytics page can be unit tested directly.
 *
 * All amounts are integer minor units (paise). Percentages are left to
 * the client: the server only returns totals, so nothing here ever
 * rounds.
 *
 * Decisions (the original plan only named this phase "analytics"):
 *   - Categories are free text, so they're grouped case-insensitively
 *     after trimming ("Food", "food ", "FOOD" are one category). The
 *     label shown is the spelling used most often, ties going to the
 *     one seen first (the service passes expenses newest first, so in
 *     practice the most recent spelling). Blank/missing categories become "Uncategorized".
 *   - Months come from the expense's own date (YYYY-MM-DD), not from
 *     when it was entered. The monthly series is contiguous from the
 *     first to the last month with spending, with empty months as 0,
 *     so a chart never silently skips a gap.
 *   - Per-member figures cover everyone who appears in the group's
 *     history, including people since removed from the group, so the
 *     totals always add up.
 */

export const UNCATEGORIZED = "Uncategorized";

export interface AnalyticsExpenseInput {
  id: string;
  description: string;
  amount: number;
  paidBy: string;
  /** YYYY-MM-DD */
  date: string;
  category: string | null;
  participants: Array<{ userId: string; amount: number }>;
}

export interface AnalyticsSettlementInput {
  fromUserId: string;
  toUserId: string;
  amount: number;
}

export interface MonthlySpend {
  /** YYYY-MM */
  month: string;
  total: number;
  count: number;
}

export interface CategorySpend {
  category: string;
  total: number;
  count: number;
}

export interface MemberSpend {
  userId: string;
  /** Total of the expenses this person paid for up front. */
  paid: number;
  /** Total of this person's own shares: what they actually consumed. */
  share: number;
  /** Settlement payments this person made to others. */
  settledOut: number;
  /** Settlement payments this person received from others. */
  settledIn: number;
  /** paid - share + settledOut - settledIn; same convention as balances. */
  balance: number;
}

export interface GroupAnalyticsTotals {
  totalSpent: number;
  expenseCount: number;
  /** Integer average, rounded to the nearest paisa. 0 with no expenses. */
  averageExpense: number;
  largestExpense: { id: string; description: string; amount: number; date: string } | null;
  firstExpenseDate: string | null;
  lastExpenseDate: string | null;
  totalSettled: number;
  settlementCount: number;
  /** Sum of every positive balance: money still waiting to be paid back. */
  outstanding: number;
}

export interface GroupAnalytics {
  totals: GroupAnalyticsTotals;
  byMonth: MonthlySpend[];
  byCategory: CategorySpend[];
  byMember: MemberSpend[];
}

function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

function monthSeries(expenses: AnalyticsExpenseInput[]): MonthlySpend[] {
  if (expenses.length === 0) return [];
  const byMonth = new Map<string, MonthlySpend>();
  for (const e of expenses) {
    const month = e.date.slice(0, 7);
    const entry = byMonth.get(month) ?? { month, total: 0, count: 0 };
    entry.total += e.amount;
    entry.count += 1;
    byMonth.set(month, entry);
  }
  const months = [...byMonth.keys()].sort();
  const last = months[months.length - 1];
  const series: MonthlySpend[] = [];
  // Bounded by the data itself; dates are validated as YYYY-MM-DD.
  for (let month = months[0]; month <= last; month = nextMonth(month)) {
    series.push(byMonth.get(month) ?? { month, total: 0, count: 0 });
  }
  return series;
}

function categoryBreakdown(expenses: AnalyticsExpenseInput[]): CategorySpend[] {
  const groups = new Map<
    string,
    { total: number; count: number; spellings: Map<string, number>; order: string[] }
  >();
  for (const e of expenses) {
    const raw = (e.category ?? "").trim();
    const label = raw === "" ? UNCATEGORIZED : raw;
    const key = raw === "" ? "\u0000uncategorized" : raw.toLowerCase();
    const g = groups.get(key) ?? {
      total: 0,
      count: 0,
      spellings: new Map<string, number>(),
      order: [] as string[],
    };
    g.total += e.amount;
    g.count += 1;
    if (!g.spellings.has(label)) g.order.push(label);
    g.spellings.set(label, (g.spellings.get(label) ?? 0) + 1);
    groups.set(key, g);
  }
  const result: CategorySpend[] = [];
  for (const g of groups.values()) {
    let best = g.order[0];
    for (const spelling of g.order) {
      if (g.spellings.get(spelling)! > g.spellings.get(best)!) best = spelling;
    }
    result.push({ category: best, total: g.total, count: g.count });
  }
  // Biggest first; ties broken by name so the order is stable.
  return result.sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
}

export function computeGroupAnalytics(params: {
  memberIds: string[];
  expenses: AnalyticsExpenseInput[];
  settlements: AnalyticsSettlementInput[];
}): GroupAnalytics {
  const { expenses, settlements } = params;

  const members = new Map<string, MemberSpend>();
  const memberFor = (userId: string) => {
    let m = members.get(userId);
    if (!m) {
      m = { userId, paid: 0, share: 0, settledOut: 0, settledIn: 0, balance: 0 };
      members.set(userId, m);
    }
    return m;
  };
  for (const id of params.memberIds) memberFor(id);

  let totalSpent = 0;
  let largest: GroupAnalyticsTotals["largestExpense"] = null;
  let first: string | null = null;
  let last: string | null = null;

  for (const e of expenses) {
    totalSpent += e.amount;
    memberFor(e.paidBy).paid += e.amount;
    for (const p of e.participants) memberFor(p.userId).share += p.amount;
    // Ties go to the earlier date, then the first one seen.
    if (
      !largest ||
      e.amount > largest.amount ||
      (e.amount === largest.amount && e.date < largest.date)
    ) {
      largest = { id: e.id, description: e.description, amount: e.amount, date: e.date };
    }
    if (first === null || e.date < first) first = e.date;
    if (last === null || e.date > last) last = e.date;
  }

  let totalSettled = 0;
  for (const s of settlements) {
    totalSettled += s.amount;
    memberFor(s.fromUserId).settledOut += s.amount;
    memberFor(s.toUserId).settledIn += s.amount;
  }

  let outstanding = 0;
  for (const m of members.values()) {
    m.balance = m.paid - m.share + m.settledOut - m.settledIn;
    if (m.balance > 0) outstanding += m.balance;
  }

  const byMember = [...members.values()].sort(
    (a, b) => b.paid - a.paid || b.share - a.share || a.userId.localeCompare(b.userId),
  );

  return {
    totals: {
      totalSpent,
      expenseCount: expenses.length,
      averageExpense: expenses.length === 0 ? 0 : Math.round(totalSpent / expenses.length),
      largestExpense: largest,
      firstExpenseDate: first,
      lastExpenseDate: last,
      totalSettled,
      settlementCount: settlements.length,
      outstanding,
    },
    byMonth: monthSeries(expenses),
    byCategory: categoryBreakdown(expenses),
    byMember,
  };
}
