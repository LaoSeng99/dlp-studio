import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DepEvent } from '../../shared/events';
import { createFakeDeps } from './deps';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('fake deps', () => {
  it('starts with everything installed and up to date by default', async () => {
    const deps = createFakeDeps(null);
    const status = await deps.status();
    expect(status.map((s) => s.installed)).toEqual([true, true, true]);
    for (const s of status) expect(s.version?.digest).toBe((await deps.latest(s.dep)).digest);
  });

  it('fresh: installs one dep with the full event sequence', async () => {
    const deps = createFakeDeps('fresh');
    expect((await deps.status()).every((s) => !s.installed)).toBe(true);
    const events: DepEvent[] = [];
    const done = deps.install('ffmpeg', (e) => events.push(e));
    await vi.runAllTimersAsync();
    const release = await done;
    expect(events[0]).toEqual({ type: 'resolved', tag: release.tag, size: release.size });
    expect(events.slice(-3)).toEqual([
      { type: 'progress', downloaded: release.size, total: release.size },
      { type: 'verifying' },
      { type: 'extracting' },
    ]);
    const status = await deps.status();
    expect(status.find((s) => s.dep === 'ffmpeg')?.installed).toBe(true);
    expect(status.filter((s) => s.installed)).toHaveLength(1);
  });

  it('setup-error: deno times out at 23% and stays missing, others still install', async () => {
    const deps = createFakeDeps('setup-error');
    const events: DepEvent[] = [];
    const deno = deps.install('deno', (e) => events.push(e));
    const ytdlp = deps.install('yt-dlp', () => {});
    const settled = Promise.allSettled([deno, ytdlp]);
    await vi.runAllTimersAsync();
    const [d, y] = await settled;
    expect(d).toMatchObject({ status: 'rejected', reason: expect.stringContaining('timed out') });
    expect(y.status).toBe('fulfilled');
    const final = events[events.length - 1];
    expect(final?.type === 'progress' && Math.round((final.downloaded / final.total) * 100)).toBe(22);
    const status = await deps.status();
    expect(status.find((s) => s.dep === 'deno')?.installed).toBe(false);
  });

  it('setup-error: the second deno install succeeds', async () => {
    const deps = createFakeDeps('setup-error');
    const first = deps.install('deno', () => {}).catch(() => 'failed');
    await vi.runAllTimersAsync();
    expect(await first).toBe('failed');
    const second = deps.install('deno', () => {});
    await vi.runAllTimersAsync();
    await expect(second).resolves.toMatchObject({ tag: 'v2.6.0' });
    expect((await deps.status()).find((s) => s.dep === 'deno')?.installed).toBe(true);
  });
});
