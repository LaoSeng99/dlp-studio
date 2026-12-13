export type Bezier = readonly [number, number, number, number];

export const EASE = {
  std: [0.2, 0.9, 0.2, 1],
  spring: [0.2, 1.3, 0.4, 1],
  springStrong: [0.2, 1.6, 0.4, 1],
  in: [0.4, 0, 1, 1],
} as const satisfies Record<string, Bezier>;

export const cssEase = (b: Bezier) => `cubic-bezier(${b.join(',')})`;
