export interface Summary { n: number; p50: number; p95: number; p99: number; max: number; over20: number }

export function percentile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

export function summarize(deltas: number[]): Summary {
  const sorted = deltas.slice().sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted.length ? sorted[sorted.length - 1] : NaN,
    over20: sorted.length ? sorted.filter((d) => d > 20).length / sorted.length : NaN,
  };
}
