import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { optimizeBalancesSchema } from "../schemas/algorithmSchemas.js";
import { optimizeSettlementsWithSteps } from "../algorithm/settlementOptimizer.js";
import { solveSettlements } from "../algorithm/exactSettlementSolver.js";
import { runBenchmark, type BenchmarkResult } from "../algorithm/benchmark.js";
import type { MemberBalance } from "../algorithm/balanceCalculator.js";

// Deliberately NOT mounted under groupsRouter: this is a public,
// stateless demo of the settlement algorithm over arbitrary
// user-supplied sample data, not tied to any real group or account.
// No auth, no DB access — just the pure algorithm.
export const algorithmRouter = Router();

algorithmRouter.post(
  "/optimize",
  validate(optimizeBalancesSchema),
  asyncHandler(async (req, res) => {
    const input: Array<{ id: string; balance: number }> = req.body.balances;
    const balances: MemberBalance[] = input.map((b) => ({ userId: b.id, balance: b.balance }));

    // optimizeSettlementsWithSteps throws a ValidationError (-> 400)
    // if the entered balances don't net to zero, same as everywhere
    // else in the app that uses this algorithm.
    const { transactions, steps } = optimizeSettlementsWithSteps(balances);

    const creditors = input.filter((b) => b.balance > 0).sort((a, b) => b.balance - a.balance);
    const debtors = input.filter((b) => b.balance < 0).sort((a, b) => a.balance - b.balance);

    res.status(200).json({
      balances: input,
      creditors,
      debtors,
      transactions,
      steps,
      // The top-level plan is always greedy's; this is the best one.
      best: solveSettlements(balances),
    });
  })
);

// Measured once and then remembered until the server restarts, so that
// anyone reloading this public page can't keep the server busy.
let benchmark: Promise<BenchmarkResult> | null = null;

algorithmRouter.get(
  "/benchmark",
  asyncHandler(async (_req, res) => {
    benchmark ??= runBenchmark().catch((err) => {
      benchmark = null; // let the next visitor try again
      throw err;
    });
    res.status(200).json(await benchmark);
  })
);
