import { setImmediate as nextTurn } from "node:timers/promises";
import type { MemberBalance } from "./balanceCalculator.js";
import {
  MAX_CONSTRAINED_PEOPLE,
  solveWithRules,
  type BlockedPair,
} from "./constrainedSettlementSolver.js";
import { solveSettlements } from "./exactSettlementSolver.js";
import { optimizeSettlements } from "./settlementOptimizer.js";

const GROUP_SIZES = [6, 8, 10, 12, 14, 16, 18];
const GROUPS_PER_SIZE = 5;
/** A quick solver is run over and over for at least this long, then averaged. */
const MIN_SAMPLE_MS = 2;

export interface BenchmarkRow {
  people: number;
  /** Median microseconds to settle one group. */
  greedyMicros: number;
  exactMicros: number;
  /** null past MAX_CONSTRAINED_PEOPLE, where that search isn't run. */
  rulesMicros: number | null;
  /** Average payments per group, without rules. */
  greedyPayments: number;
  exactPayments: number;
}

export interface BenchmarkResult {
  groupsPerSize: number;
  rows: BenchmarkRow[];
}

/**
 * Times the three solvers on made-up groups of growing size. The groups
 * are the same on every run; only the times differ.
 *
 * Other requests get a turn between measurements, because the solvers
 * block the server's only thread while they run.
 */
export async function runBenchmark(): Promise<BenchmarkResult> {
  // The first pass runs before the engine has optimized the code, which
  // made 6 people look slower than 14. Do it once and discard it.
  await measureAllSizes();
  return { groupsPerSize: GROUPS_PER_SIZE, rows: await measureAllSizes() };
}

async function measureAllSizes(): Promise<BenchmarkRow[]> {
  const rows: BenchmarkRow[] = [];
  for (const people of GROUP_SIZES) rows.push(await measureSize(people));
  return rows;
}

async function measureSize(people: number): Promise<BenchmarkRow> {
  const random = seededRandom(people);
  const greedy: number[] = [];
  const exact: number[] = [];
  const rules: number[] = [];
  let greedyPayments = 0;
  let exactPayments = 0;

  for (let i = 0; i < GROUPS_PER_SIZE; i++) {
    const balances = sampleBalances(people, random);
    greedyPayments += optimizeSettlements(balances).length;
    exactPayments += solveSettlements(balances).transactions.length;

    greedy.push(await timeMicros(() => optimizeSettlements(balances)));
    exact.push(await timeMicros(() => solveSettlements(balances)));
    if (people <= MAX_CONSTRAINED_PEOPLE) {
      const blocked = await costlyRules(balances);
      rules.push(await timeMicros(() => solveWithRules(balances, blocked)));
    }
  }

  return {
    people,
    greedyMicros: median(greedy),
    exactMicros: median(exact),
    rulesMicros: rules.length > 0 ? median(rules) : null,
    greedyPayments: greedyPayments / GROUPS_PER_SIZE,
    exactPayments: exactPayments / GROUPS_PER_SIZE,
  };
}

/**
 * Balances in steps of ₹50 that add up to zero. Everyone's amount is
 * different, so no two people simply cancel out: the exact solver takes
 * such pairs out first, which would leave it a smaller group to search.
 */
export function sampleBalances(people: number, random: () => number): MemberBalance[] {
  const maxSteps = 60;
  for (;;) {
    const steps = new Set<number>();
    while (steps.size < people - 1) steps.add(1 + Math.floor(random() * maxSteps));
    const signed = [...steps].map((s) => (random() < 0.5 ? -s : s));

    const last = -signed.reduce((sum, s) => sum + s, 0);
    if (last === 0 || Math.abs(last) > maxSteps || steps.has(Math.abs(last))) continue;
    return [...signed, last].map((s, i) => ({ userId: `P${i + 1}`, balance: s * 5000 }));
  }
}

/**
 * Blocks one payment of the current plan after another until the rules
 * cost an extra payment. Before that point the solver can often stop
 * early, and the time would say little about the search. Stops short of
 * rules that make settling impossible.
 */
async function costlyRules(balances: MemberBalance[]): Promise<BlockedPair[]> {
  const blocked: BlockedPair[] = [];
  for (;;) {
    const plan = solveWithRules(balances, blocked);
    if (plan.transactions.length > plan.unrestrictedTransactionCount) return blocked;
    if (plan.ruleBreaking.length > 0) return blocked.slice(0, -1);
    const next = plan.transactions[0];
    blocked.push([next.from, next.to]);
    await nextTurn();
  }
}

async function timeMicros(solve: () => unknown): Promise<number> {
  await nextTurn();
  const start = performance.now();
  let runs = 0;
  let elapsed: number;
  do {
    solve();
    runs++;
    elapsed = performance.now() - start;
  } while (elapsed < MIN_SAMPLE_MS);
  return (elapsed * 1000) / runs;
}

function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/** Small seeded generator (mulberry32), so every run times the same groups. */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
