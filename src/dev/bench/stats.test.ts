import { describe, expect, it } from "vitest";
import { percentile, summarize } from "./stats";

describe("percentile", () => {
  it("uses nearest-rank", () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(xs, 0.5)).toBe(50);
    expect(percentile(xs, 0.95)).toBe(95);
    expect(percentile(xs, 1)).toBe(100);
    expect(percentile([7], 0.95)).toBe(7);
  });

  it("is NaN for no samples", () => {
    expect(percentile([], 0.95)).toBeNaN();
  });
});

describe("summarize", () => {
  it("counts frames over 20ms as a fraction", () => {
    const r = summarize([16.7, 16.6, 33.3, 16.7]);
    expect(r.over20).toBe(0.25);
    expect(r.max).toBe(33.3);
    expect(r.n).toBe(4);
  });
});
