/** 0.84 µs, 41 µs, 4.2 ms: two significant digits, in whichever unit reads best. */
export function formatMicros(micros: number): string {
  // Rounded first, so 999.6 µs becomes 1 ms and not 1,000 µs.
  const rounded = Number(micros.toPrecision(2));
  return rounded < 1000 ? `${rounded} µs` : `${Number((rounded / 1000).toPrecision(2))} ms`;
}

/** Powers of ten that enclose min and max. Always at least two. */
export function logTicks(min: number, max: number): number[] {
  const first = Math.floor(Math.log10(min));
  const last = Math.max(first + 1, Math.ceil(Math.log10(max)));
  return Array.from({ length: last - first + 1 }, (_, i) => Number(`1e${first + i}`));
}
