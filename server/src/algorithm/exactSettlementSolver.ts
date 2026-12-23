import type { MemberBalance } from "./balanceCalculator.js";
import { optimizeSettlements, type SettlementTransaction } from "./settlementOptimizer.js";

/**
 * Most people the exact search will take on, counted after settled
 * members and exact pairs are removed. The search visits 2^n subsets
 * and runs on the server's only thread (also for the public demo), so
 * this is what bounds how long one request can hold it.
 */
export const MAX_EXACT_PEOPLE = 18;

export interface SettlementSolution {
  transactions: SettlementTransaction[];
  /** Which plan was used. Greedy is kept whenever nothing beats it. */
  method: "greedy" | "exact";
  /** True when no plan with fewer payments can exist. */
  isMinimal: boolean;
  /** What the greedy optimizer needs for the same balances. */
  greedyTransactionCount: number;
  /** User ids that settle among themselves, one list per separate cluster of payments. */
  groups: string[][];
}

/**
 * Finds a plan with the fewest possible payments.
 *
 * The idea: k people whose balances sum to zero can always settle in
 * k - 1 payments. So if n people can be split into g separate groups
 * that each sum to zero, n - g payments are enough, and no plan can do
 * better (the people connected by any plan's payments form exactly such
 * groups). Fewest payments therefore means most zero-sum groups.
 *
 * Finding that split is NP-hard, so the search is exponential and is
 * capped at MAX_EXACT_PEOPLE. Past the cap, the best plan found is
 * returned and `isMinimal` says whether it could still be proven.
 */
export function solveSettlements(balances: MemberBalance[]): SettlementSolution {
  // Also validates that the balances net to zero.
  const greedy = optimizeSettlements(balances);
  const finish = (transactions: SettlementTransaction[], isMinimal: boolean): SettlementSolution => {
    // On a tie keep greedy: it's the simpler plan to explain.
    const useGreedy = greedy.length <= transactions.length;
    const chosen = useGreedy ? greedy : transactions;
    return {
      transactions: chosen,
      method: useGreedy ? "greedy" : "exact",
      isMinimal,
      greedyTransactionCount: greedy.length,
      groups: connectedGroups(chosen),
    };
  };

  const { pairs, rest } = takeExactPairs(balances);

  // With the pairs gone, every zero-sum group has at least three people,
  // one of them a creditor and one a debtor. That caps the group count.
  const creditorCount = rest.filter((b) => b.balance > 0).length;
  const maxGroups = Math.min(
    creditorCount,
    rest.length - creditorCount,
    Math.floor(rest.length / 3)
  );
  const lowerBound = pairs.length + rest.length - maxGroups;
  if (greedy.length === lowerBound) return finish(greedy, true);

  if (rest.length > MAX_EXACT_PEOPLE) {
    const candidate = [...pairs, ...optimizeSettlements(rest)];
    return finish(candidate, Math.min(candidate.length, greedy.length) === lowerBound);
  }

  // Greedy settles a zero-sum group of k in at most k - 1 payments, and
  // that's all we need once the groups themselves are right.
  const exact = [...pairs, ...splitIntoZeroSumGroups(rest).flatMap(optimizeSettlements)];
  return finish(exact, true);
}

/**
 * Settles everyone who owes exactly what someone else is owed. This
 * never costs a payment: if the two were in different groups of a best
 * split, pairing them and merging what's left gives as many groups.
 */
function takeExactPairs(balances: MemberBalance[]): {
  pairs: SettlementTransaction[];
  rest: MemberBalance[];
} {
  // Sorted by id so the result doesn't depend on input order.
  const people = balances
    .filter((b) => b.balance !== 0)
    .sort((a, b) => a.userId.localeCompare(b.userId));

  const debtorsByAmount = new Map<number, MemberBalance[]>();
  for (const person of people) {
    if (person.balance > 0) continue;
    const sameAmount = debtorsByAmount.get(-person.balance);
    if (sameAmount) sameAmount.push(person);
    else debtorsByAmount.set(-person.balance, [person]);
  }

  const pairs: SettlementTransaction[] = [];
  const paired = new Set<string>();
  for (const creditor of people) {
    if (creditor.balance < 0) continue;
    const debtor = debtorsByAmount.get(creditor.balance)?.shift();
    if (!debtor) continue;
    pairs.push({ from: debtor.userId, to: creditor.userId, amount: creditor.balance });
    paired.add(creditor.userId).add(debtor.userId);
  }
  return { pairs, rest: people.filter((p) => !paired.has(p.userId)) };
}

/**
 * Splits people into as many zero-sum groups as possible, using dynamic
 * programming over subsets (each bit of a mask is one person).
 *
 * best[mask] is the most zero-sum groups you can complete by adding the
 * people in `mask` one at a time, scoring a point every time the running
 * total returns to zero. O(2^n * n) time, O(2^n) memory.
 */
function splitIntoZeroSumGroups(people: MemberBalance[]): MemberBalance[][] {
  const size = 1 << people.length;
  const sum = new Float64Array(size); // exact for integers up to 2^53
  const best = new Uint8Array(size);

  for (let mask = 1; mask < size; mask++) {
    const lowest = 31 - Math.clz32(mask & -mask);
    sum[mask] = sum[mask & (mask - 1)] + people[lowest].balance;

    let most = 0;
    for (let bits = mask; bits !== 0; bits &= bits - 1) {
      const without = best[mask ^ (bits & -bits)];
      if (without > most) most = without;
    }
    best[mask] = sum[mask] === 0 ? most + 1 : most;
  }

  // Walk back from everyone to no one. Each time the total is zero, the
  // people removed since the last zero form one complete group.
  const groups: MemberBalance[][] = [];
  let mask = size - 1;
  while (mask !== 0) {
    let target = best[mask];
    if (sum[mask] === 0) {
      groups.push([]);
      target--;
    }
    const next = people.findIndex((_, i) => mask & (1 << i) && best[mask ^ (1 << i)] === target);
    groups[groups.length - 1].push(people[next]);
    mask ^= 1 << next;
  }
  return groups;
}

/** The clusters of people linked by payments, in order of first payment. */
export function connectedGroups(transactions: SettlementTransaction[]): string[][] {
  let groups: string[][] = [];
  for (const { from, to } of transactions) {
    const touching = groups.filter((g) => g.includes(from) || g.includes(to));
    const merged = [...new Set([...touching.flat(), from, to])];
    const position = touching.length > 0 ? groups.indexOf(touching[0]) : groups.length;
    groups[position] = merged;
    groups = groups.filter((g) => !touching.includes(g));
  }
  return groups;
}
