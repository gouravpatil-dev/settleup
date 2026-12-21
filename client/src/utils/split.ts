/**
 * Client-side preview of how an expense will be split, so the form can
 * show "₹333.34 / ₹333.33 / ₹333.33" before submitting. Mirrors the
 * server's largest-remainder apportionment (server/src/services/
 * splitCalculator.ts) so the preview matches what gets saved. The
 * server stays the source of truth; this is display only.
 */
export function apportion(totalMinor: number, weights: number[]): number[] {
  const weightSum = weights.reduce((s, w) => s + w, 0);
  if (totalMinor <= 0 || weightSum <= 0) return weights.map(() => 0);

  const exact = weights.map((w) => (totalMinor * w) / weightSum);
  const floored = exact.map(Math.floor);
  let remainder = totalMinor - floored.reduce((s, v) => s + v, 0);

  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);

  for (const { i } of order) {
    if (remainder <= 0) break;
    floored[i] += 1;
    remainder -= 1;
  }
  return floored;
}
