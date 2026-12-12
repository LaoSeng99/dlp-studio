export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Looks the globals up per call so vitest's fake timers take effect after import. */
export const realClock: Clock = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface Step {
  delay: number;
  run(): void;
}

/** Runs steps one after another; each delay counts from the previous step. Returns a stop function. */
export function play(clock: Clock, steps: Step[]): () => void {
  let handle: unknown = null;
  let i = 0;
  const next = () => {
    if (i >= steps.length) return;
    const step = steps[i++];
    handle = clock.setTimeout(() => {
      handle = null;
      step.run();
      next();
    }, step.delay);
  };
  next();
  return () => {
    i = steps.length;
    if (handle !== null) clock.clearTimeout(handle);
    handle = null;
  };
}
