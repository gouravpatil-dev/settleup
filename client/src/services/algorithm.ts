import { apiFetch } from "./api";
import type { AlgorithmBenchmark, AlgorithmDemoResult } from "../types";

export function optimizeSampleBalances(
  balances: Array<{ id: string; balance: number }>
): Promise<AlgorithmDemoResult> {
  return apiFetch("/algorithm/optimize", {
    method: "POST",
    body: JSON.stringify({ balances }),
  });
}

export function getAlgorithmBenchmark(): Promise<AlgorithmBenchmark> {
  return apiFetch("/algorithm/benchmark");
}
