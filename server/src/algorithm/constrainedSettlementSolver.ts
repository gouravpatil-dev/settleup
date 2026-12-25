import type { MemberBalance } from "./balanceCalculator.js";
import { connectedGroups, solveSettlements, type SettlementSolution } from "./exactSettlementSolver.js";
import { optimizeSettlements, type SettlementTransaction } from "./settlementOptimizer.js";

/** Two people who shouldn't pay each other, in either direction. */
export type BlockedPair = readonly [string, string];

/**
 * Most unsettled people the exact search takes on when rules get in the
 * way. Lower than MAX_EXACT_PEOPLE because this search looks at subsets
 * of subsets (about 3^n / 2 steps in the worst case, not 2^n).
 */
export const MAX_CONSTRAINED_PEOPLE = 14;

export interface ConstrainedSolution extends SettlementSolution {
  /** True when the rules forced a different plan than the group would otherwise get. */
  changedByRules: boolean;
  /** Payments needed if there were no rules. */
  unrestrictedTransactionCount: number;
  /**
   * Payments that go against a rule because the debts can't be settled
   * without them. They carry the smallest total amount possible.
   */
  ruleBreaking: SettlementTransaction[];
}

/**
 * Finds a plan with the fewest payments in which no blocked pair pays
 * each other. Money still only moves from people who owe to people who
 * are owed: nobody is asked to pass on someone else's payment.
 *
 * `isMinimal` here means the fewest payments that follow the rules.
 */
export function solveWithRules(balances: MemberBalance[], blockedPairs: BlockedPair[]): ConstrainedSolution {
  const unrestricted = solveSettlements(balances);
  const blocked = new Set(blockedPairs.map(([a, b]) => pairKey(a, b)));
  const isBlocked = (a: string, b: string) => blocked.has(pairKey(a, b));

  // Rules can only ever add payments, so a plan that already follows
  // them can't be improved on.
  if (!unrestricted.transactions.some((tx) => isBlocked(tx.from, tx.to))) {
    return {
      ...unrestricted,
      changedByRules: false,
      unrestrictedTransactionCount: unrestricted.transactions.length,
      ruleBreaking: [],
    };
  }

  const finish = (
    transactions: SettlementTransaction[],
    method: SettlementSolution["method"],
    isMinimal: boolean
  ): ConstrainedSolution => ({
    transactions,
    method,
    isMinimal,
    greedyTransactionCount: unrestricted.greedyTransactionCount,
    groups: connectedGroups(transactions),
    changedByRules: true,
    unrestrictedTransactionCount: unrestricted.transactions.length,
    ruleBreaking: transactions.filter((tx) => isBlocked(tx.from, tx.to)),
  });

  // Sorted by id so the result doesn't depend on input order.
  const people = balances
    .filter((b) => b.balance !== 0)
    .sort((a, b) => a.userId.localeCompare(b.userId));

  const { transactions: allowed, leftover } = settleAllowed(people, isBlocked);
  if (leftover.length > 0) {
    // Everyone left over can only pay someone they're blocked from.
    return finish([...allowed, ...optimizeSettlements(leftover)], "greedy", false);
  }

  const provenMinimal = (count: number) =>
    unrestricted.isMinimal && count === unrestricted.transactions.length;
  if (provenMinimal(allowed.length)) return finish(allowed, "greedy", true);
  if (people.length > MAX_CONSTRAINED_PEOPLE) return finish(allowed, "greedy", false);

  const exact = splitIntoAllowedGroups(people, isBlocked).flatMap(
    (group) => settleAllowed(group, isBlocked).transactions
  );
  return exact.length < allowed.length ? finish(exact, "exact", true) : finish(allowed, "greedy", true);
}

function pairKey(a: string, b: string): string {
  return JSON.stringify(a < b ? [a, b] : [b, a]);
}

type IsBlocked = (a: string, b: string) => boolean;

/**
 * Settles as much as the rules allow, in at most n - 1 payments.
 * `leftover` is what can't be settled without breaking a rule.
 */
function settleAllowed(
  people: MemberBalance[],
  isBlocked: IsBlocked
): { transactions: SettlementTransaction[]; leftover: MemberBalance[] } {
  const greedy = greedyAllowed(people, isBlocked);
  if (greedy) return { transactions: greedy, leftover: [] };

  // Greedy can use up the one person somebody was allowed to pay, so
  // fall back to maximum flow, which finds a full plan if one exists.
  const debtors = people.filter((p) => p.balance < 0);
  const creditors = people.filter((p) => p.balance > 0);
  const flow = maxAllowedFlow(debtors, creditors, isBlocked);
  removeCycles(flow);

  const transactions: SettlementTransaction[] = [];
  const paid = debtors.map(() => 0);
  const received = creditors.map(() => 0);
  flow.forEach((row, d) =>
    row.forEach((amount, c) => {
      if (amount === 0) return;
      transactions.push({ from: debtors[d].userId, to: creditors[c].userId, amount });
      paid[d] += amount;
      received[c] += amount;
    })
  );
  const leftover = [
    ...debtors.map((p, d) => ({ userId: p.userId, balance: p.balance + paid[d] })),
    ...creditors.map((p, c) => ({ userId: p.userId, balance: p.balance - received[c] })),
  ].filter((p) => p.balance !== 0);
  return { transactions, leftover };
}

/**
 * Biggest debtor pays the biggest creditor they're allowed to, until
 * done. Every payment settles at least one person and the last settles
 * two, so a finished plan has at most n - 1 payments. Returns null if it
 * gets stuck, which doesn't prove that no plan exists.
 */
function greedyAllowed(people: MemberBalance[], isBlocked: IsBlocked): SettlementTransaction[] | null {
  const left = people.map((p) => ({ ...p }));
  const transactions: SettlementTransaction[] = [];
  for (;;) {
    let debtor: MemberBalance | undefined;
    for (const p of left) {
      if (p.balance < 0 && (!debtor || p.balance < debtor.balance)) debtor = p;
    }
    if (!debtor) return transactions;

    let creditor: MemberBalance | undefined;
    for (const p of left) {
      if (p.balance <= 0 || isBlocked(debtor.userId, p.userId)) continue;
      if (!creditor || p.balance > creditor.balance) creditor = p;
    }
    if (!creditor) return null;

    const amount = Math.min(-debtor.balance, creditor.balance);
    transactions.push({ from: debtor.userId, to: creditor.userId, amount });
    debtor.balance += amount;
    creditor.balance -= amount;
  }
}

/** flow[d][c]: what each debtor pays each creditor, moving as much as the rules allow (Edmonds-Karp). */
function maxAllowedFlow(
  debtors: MemberBalance[],
  creditors: MemberBalance[],
  isBlocked: IsBlocked
): number[][] {
  const flow = debtors.map(() => creditors.map(() => 0));
  const allowed = debtors.map((d) => creditors.map((c) => !isBlocked(d.userId, c.userId)));
  const owes = debtors.map((d) => -d.balance);
  const owed = creditors.map((c) => c.balance);

  for (;;) {
    // Breadth-first from everyone who still owes. Going from a creditor
    // back to a debtor means taking back some of an earlier payment.
    const payerOf = creditors.map(() => -1);
    const takenBackFrom = debtors.map(() => -1);
    const seen = owes.map((amount) => amount > 0);
    const queue = debtors.map((_, d) => d).filter((d) => seen[d]);
    let end = -1;
    for (let i = 0; i < queue.length && end === -1; i++) {
      const d = queue[i];
      for (let c = 0; c < creditors.length; c++) {
        if (!allowed[d][c] || payerOf[c] !== -1) continue;
        payerOf[c] = d;
        if (owed[c] > 0) {
          end = c;
          break;
        }
        for (let other = 0; other < debtors.length; other++) {
          if (seen[other] || flow[other][c] === 0) continue;
          seen[other] = true;
          takenBackFrom[other] = c;
          queue.push(other);
        }
      }
    }
    if (end === -1) return flow;

    let amount = owed[end];
    let start = payerOf[end];
    while (takenBackFrom[start] !== -1) {
      amount = Math.min(amount, flow[start][takenBackFrom[start]]);
      start = payerOf[takenBackFrom[start]];
    }
    amount = Math.min(amount, owes[start]);

    owed[end] -= amount;
    owes[start] -= amount;
    for (let c = end; ; ) {
      const d = payerOf[c];
      flow[d][c] += amount;
      if (takenBackFrom[d] === -1) break;
      c = takenBackFrom[d];
      flow[d][c] -= amount;
    }
  }
}

/**
 * Reroutes money around cycles of payments until none are left, without
 * changing what anyone pays or receives in total. Payments then form a
 * forest, so each group of k linked people needs only k - 1 of them.
 */
function removeCycles(flow: number[][]): void {
  const debtorCount = flow.length;
  // Forest built so far. Nodes are debtors, then creditors.
  const links: Set<number>[] = Array.from(
    { length: debtorCount + (flow[0]?.length ?? 0) },
    () => new Set<number>()
  );
  const cell = (a: number, b: number): [number, number] =>
    a < debtorCount ? [a, b - debtorCount] : [b, a - debtorCount];

  for (let d = 0; d < debtorCount; d++) {
    for (let c = 0; c < flow[d].length; c++) {
      if (flow[d][c] === 0) continue;
      const creditorNode = debtorCount + c;
      const path = findPath(links, d, creditorNode);
      if (path) {
        // The path plus this payment is a cycle. Lower this payment and
        // every second one on the path, and raise the others to match.
        const steps = path.slice(1).map((node, i) => cell(path[i], node));
        const amount = Math.min(flow[d][c], ...steps.filter((_, i) => i % 2 === 1).map(([x, y]) => flow[x][y]));
        flow[d][c] -= amount;
        steps.forEach(([x, y], i) => {
          flow[x][y] += i % 2 === 1 ? -amount : amount;
          if (flow[x][y] === 0) {
            links[x].delete(debtorCount + y);
            links[debtorCount + y].delete(x);
          }
        });
      }
      if (flow[d][c] > 0) {
        links[d].add(creditorNode);
        links[creditorNode].add(d);
      }
    }
  }
}

function findPath(links: Set<number>[], from: number, to: number): number[] | null {
  const previous = new Map<number, number>([[from, from]]);
  const queue = [from];
  for (const node of queue) {
    if (node === to) {
      const path = [to];
      while (path[0] !== from) path.unshift(previous.get(path[0])!);
      return path;
    }
    for (const next of links[node]) {
      if (previous.has(next)) continue;
      previous.set(next, node);
      queue.push(next);
    }
  }
  return null;
}

/**
 * Splits people into as many groups as possible that each sum to zero
 * and can settle among themselves within the rules. As in the
 * unrestricted solver, n people in g groups need n - g payments.
 *
 * The faster "count the zeros" search used there doesn't work here: it
 * never looks at who is in a group, and now that matters. Expects that
 * everyone together can settle within the rules.
 */
function splitIntoAllowedGroups(people: MemberBalance[], isBlocked: IsBlocked): MemberBalance[][] {
  const size = 1 << people.length;
  const sum = new Float64Array(size);
  const most = new Int8Array(size).fill(-1); // -1: can't be split into allowed groups
  const lastGroup = new Int32Array(size);
  const canSettle = new Int8Array(size).fill(-1); // -1: not checked yet
  most[0] = 0;

  const members = (mask: number) => people.filter((_, i) => mask & (1 << i));
  const isAllowedGroup = (mask: number) => {
    if (canSettle[mask] === -1) {
      canSettle[mask] = settleAllowed(members(mask), isBlocked).leftover.length === 0 ? 1 : 0;
    }
    return canSettle[mask] === 1;
  };

  for (let mask = 1; mask < size; mask++) {
    const lowest = mask & -mask;
    sum[mask] = sum[mask ^ lowest] + people[31 - Math.clz32(lowest)].balance;
    if (sum[mask] !== 0) continue;

    // Try every group containing the first person, so that each split is
    // only looked at once.
    const others = mask ^ lowest;
    for (let sub = others; ; sub = (sub - 1) & others) {
      const group = sub | lowest;
      const before = most[mask ^ group];
      if (sum[group] === 0 && before !== -1 && before + 1 > most[mask] && isAllowedGroup(group)) {
        most[mask] = before + 1;
        lastGroup[mask] = group;
      }
      if (sub === 0) break;
    }
  }

  const groups: MemberBalance[][] = [];
  for (let mask = size - 1; mask !== 0; mask ^= lastGroup[mask]) groups.push(members(lastGroup[mask]));
  return groups;
}
