import { describe, expect, it } from 'vitest';
import type { Installed, Release } from '../shared/events';
import { CHECK_EVERY_MS, dueForCheck, hasUpdate, tileFromStatus, tileProgress, tileReducer, type TileAction, type TileState } from './deps';

const REL: Release = { tag: '2026.12.06', publishedAt: null, asset: 'yt-dlp_win.zip', digest: 'sha256:bb', size: 200 };
const inst = (digest: string, tag = REL.tag): Installed => ({ tag, publishedAt: null, asset: REL.asset, digest });

const run = (actions: TileAction[], from: TileState = { kind: 'idle' }) => actions.reduce(tileReducer, from);

describe('hasUpdate', () => {
  it('missing install always needs one', () => {
    expect(hasUpdate(null, REL)).toBe(true);
  });

  it('compares digests, not tags', () => {
    expect(hasUpdate(inst('sha256:bb'), REL)).toBe(false);
    expect(hasUpdate(inst('sha256:aa'), REL)).toBe(true);
    expect(hasUpdate(inst('sha256:aa', 'latest'), { ...REL, tag: 'latest' })).toBe(true);
  });
});

describe('dueForCheck', () => {
  const T = 1_000_000_000_000;
  it.each<[number | null, number, boolean]>([
    [null, T, true],
    [T, T + CHECK_EVERY_MS - 1, false],
    [T, T + CHECK_EVERY_MS, true],
    [T, T - 1, true],
  ])('last %s, now %d -> %s', (last, now, due) => {
    expect(dueForCheck(last, now)).toBe(due);
  });
});

describe('tileFromStatus', () => {
  it('installed with a version is done, anything else is idle', () => {
    expect(tileFromStatus({ dep: 'yt-dlp', installed: true, version: inst('sha256:bb') })).toEqual({ kind: 'done', tag: REL.tag });
    expect(tileFromStatus({ dep: 'yt-dlp', installed: true, version: null })).toEqual({ kind: 'idle' });
    expect(tileFromStatus({ dep: 'yt-dlp', installed: false, version: null })).toEqual({ kind: 'idle' });
    expect(tileFromStatus(null)).toEqual({ kind: 'idle' });
  });
});

describe('tileReducer', () => {
  it('walks the happy path in the order rust emits', () => {
    const seen: TileState['kind'][] = [];
    let t: TileState = { kind: 'idle' };
    for (const a of [
      { type: 'start' },
      { type: 'resolved', tag: REL.tag, size: 200 },
      { type: 'progress', downloaded: 50, total: 200 },
      { type: 'verifying' },
      { type: 'extracting' },
      { type: 'installed', release: REL },
    ] as TileAction[]) {
      t = tileReducer(t, a);
      seen.push(t.kind);
    }
    expect(seen).toEqual(['resolving', 'downloading', 'downloading', 'verifying', 'extracting', 'done']);
    expect(t).toEqual({ kind: 'done', tag: REL.tag });
  });

  it('progress keeps the tag from resolved and takes the latest total', () => {
    const t = run([{ type: 'start' }, { type: 'resolved', tag: 'v1', size: 100 }, { type: 'progress', downloaded: 30, total: 120 }]);
    expect(t).toEqual({ kind: 'downloading', tag: 'v1', downloaded: 30, total: 120 });
  });

  it('progress without resolved still downloads, tag unknown', () => {
    expect(run([{ type: 'start' }, { type: 'progress', downloaded: 1, total: 2 }])).toMatchObject({ kind: 'downloading', tag: null });
  });

  it('a late progress does not pull verifying back to downloading', () => {
    const t = run([{ type: 'start' }, { type: 'resolved', tag: 'v1', size: 1 }, { type: 'verifying' }, { type: 'progress', downloaded: 1, total: 1 }]);
    expect(t).toEqual({ kind: 'verifying', tag: 'v1' });
  });

  it('events after done or error are ignored', () => {
    const done: TileState = { kind: 'done', tag: 'v1' };
    expect(run([{ type: 'extracting' }, { type: 'progress', downloaded: 1, total: 2 }], done)).toBe(done);
    const err: TileState = { kind: 'error', tag: null, message: 'x', at: 0.2 };
    expect(run([{ type: 'progress', downloaded: 1, total: 2 }], err)).toBe(err);
  });

  it('failure keeps the progress it reached', () => {
    const t = run([{ type: 'start' }, { type: 'resolved', tag: 'v1', size: 100 }, { type: 'progress', downloaded: 23, total: 100 }, { type: 'failed', error: 'timeout' }]);
    expect(t).toEqual({ kind: 'error', tag: 'v1', message: 'timeout', at: 0.23 });
    expect(tileProgress(t)).toBe(0.23);
  });

  it('start resets from error and from done (retry and update)', () => {
    expect(tileReducer({ kind: 'error', tag: null, message: 'x', at: 0.5 }, { type: 'start' })).toEqual({ kind: 'resolving' });
    expect(tileReducer({ kind: 'done', tag: 'v1' }, { type: 'start' })).toEqual({ kind: 'resolving' });
  });
});

describe('tileProgress', () => {
  it.each<[TileState, number]>([
    [{ kind: 'idle' }, 0],
    [{ kind: 'resolving' }, 0],
    [{ kind: 'downloading', tag: null, downloaded: 61, total: 100 }, 0.61],
    [{ kind: 'downloading', tag: null, downloaded: 5, total: 0 }, 0],
    [{ kind: 'downloading', tag: null, downloaded: 150, total: 100 }, 1],
    [{ kind: 'verifying', tag: null }, 1],
    [{ kind: 'extracting', tag: null }, 1],
    [{ kind: 'done', tag: 'v1' }, 1],
  ])('%j -> %d', (t, p) => {
    expect(tileProgress(t)).toBe(p);
  });
});
