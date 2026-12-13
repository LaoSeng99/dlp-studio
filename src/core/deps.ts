import type { DepEvent, DepStatus, Installed, Release } from '../shared/events';

export const hasUpdate = (installed: Installed | null, latest: Release) =>
  installed === null || installed.digest !== latest.digest;

export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/** A clock that moved backwards also counts as due, or a wrong future stamp would block checks for good. */
export const dueForCheck = (last: number | null, now: number): boolean =>
  last === null || now - last >= CHECK_EVERY_MS || now < last;

export type TileState =
  | { kind: 'idle' }
  | { kind: 'resolving' }
  | { kind: 'downloading'; tag: string | null; downloaded: number; total: number }
  | { kind: 'verifying'; tag: string | null }
  | { kind: 'extracting'; tag: string | null }
  | { kind: 'done'; tag: string }
  /** `at` keeps the ring where it stopped, as in the mock. */
  | { kind: 'error'; tag: string | null; message: string; at: number };

export type TileAction =
  | { type: 'start' }
  | DepEvent
  | { type: 'installed'; release: Release }
  | { type: 'failed'; error: string };

export const tileFromStatus = (s: DepStatus | null): TileState =>
  s?.installed && s.version ? { kind: 'done', tag: s.version.tag } : { kind: 'idle' };

const RANK: Record<TileState['kind'], number> = {
  idle: 0, resolving: 1, downloading: 2, verifying: 3, extracting: 4, done: 5, error: 5,
};

const tagOf = (t: TileState) => ('tag' in t ? t.tag : null);

/** Channel events can land after the invoke settles, so events never move a tile backwards or out of done/error. */
export function tileReducer(t: TileState, a: TileAction): TileState {
  switch (a.type) {
    case 'start':
      return { kind: 'resolving' };
    case 'installed':
      return { kind: 'done', tag: a.release.tag };
    case 'failed':
      return { kind: 'error', tag: tagOf(t), message: a.error, at: tileProgress(t) };
  }
  const next = fromEvent(t, a);
  return RANK[next.kind] >= RANK[t.kind] && RANK[t.kind] < RANK.done ? next : t;
}

function fromEvent(t: TileState, e: DepEvent): TileState {
  switch (e.type) {
    case 'resolved':
      return { kind: 'downloading', tag: e.tag, downloaded: 0, total: e.size };
    case 'progress':
      return { kind: 'downloading', tag: tagOf(t), downloaded: e.downloaded, total: e.total };
    case 'verifying':
      return { kind: 'verifying', tag: tagOf(t) };
    case 'extracting':
      return { kind: 'extracting', tag: tagOf(t) };
  }
}

/** 0–1 for the ring. */
export function tileProgress(t: TileState): number {
  switch (t.kind) {
    case 'downloading':
      return t.total > 0 ? Math.min(1, Math.max(0, t.downloaded / t.total)) : 0;
    case 'verifying':
    case 'extracting':
    case 'done':
      return 1;
    case 'error':
      return t.at;
    default:
      return 0;
  }
}
