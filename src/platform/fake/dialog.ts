import type { DialogApi } from '../types';

export interface FakeDialog extends DialogApi {
  /** The `initial` of each call, in order. */
  readonly calls: (string | undefined)[];
  /** Queues the next answers; null means the user cancelled. With the queue empty, a fixed folder is picked. */
  answer(...next: (string | null)[]): void;
}

export const FAKE_PICKED = 'D:\\Downloads\\dlp-studio';

export function createFakeDialog(): FakeDialog {
  const calls: (string | undefined)[] = [];
  const queue: (string | null)[] = [];
  return {
    calls,
    answer: (...next) => void queue.push(...next),
    async pickFolder(initial) {
      calls.push(initial);
      return queue.length > 0 ? queue.shift()! : FAKE_PICKED;
    },
  };
}
