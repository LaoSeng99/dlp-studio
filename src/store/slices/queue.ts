import type { Slice } from '../types';

export interface Counters {
  running: number;
  prefetching: number;
}

export interface QueueSlice {
  /** Processes the two pools have started and not yet settled. Queued tasks are not counted. */
  counters: Counters;
}

export const createQueueSlice: Slice<QueueSlice> = () => ({
  counters: { running: 0, prefetching: 0 },
});
