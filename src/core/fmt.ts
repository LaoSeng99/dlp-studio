const UNITS = ['B', 'KB', 'MB', 'GB'] as const;

function unitOf(n: number): number {
  let u = 0;
  while (u < UNITS.length - 1 && Math.abs(n) >= 1024 ** (u + 1)) u++;
  return u;
}

const scaled = (n: number, u: number) => {
  const v = n / 1024 ** u;
  return u >= 3 ? v.toFixed(1) : String(Math.round(v));
};

/** Binary units with Windows' labels (1 MB = 1024² bytes), as Explorer shows sizes. */
export function fmtBytes(n: number): string {
  const u = unitOf(n);
  return `${scaled(n, u)} ${UNITS[u]}`;
}

/** `117 / 196 MB`: both sides in the total's unit. */
export function fmtBytesOf(done: number, total: number): string {
  const u = unitOf(total);
  return `${scaled(done, u)} / ${scaled(total, u)} ${UNITS[u]}`;
}
