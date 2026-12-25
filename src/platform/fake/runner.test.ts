import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunEvent } from '../../shared/events';
import { createFakeRunner } from './runner';

const ISO = ['--ignore-config', '--encoding', 'utf-8'];
const download = (url = 'https://example.com/v/1') => [...ISO, '-P', 'D:\\Out', url];

const last = <T,>(a: T[]): T | undefined => a[a.length - 1];

function collect() {
  const events: RunEvent[] = [];
  return { events, on: (ev: RunEvent) => events.push(ev) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('fake runner', () => {
  it.each([
    ['no --ignore-config', ['--encoding', 'utf-8', 'https://example.com/v/1'], '--ignore-config'],
    ['no --encoding', ['--ignore-config', 'https://example.com/v/1'], '--encoding utf-8'],
    ['wrong encoding', ['--ignore-config', '--encoding', 'cp1252', 'https://example.com/v/1'], '--encoding utf-8'],
    ['encoding is the last arg', ['--ignore-config', '--encoding'], '--encoding utf-8'],
  ])('rejects args with %s', async (_, args, flag) => {
    await expect(createFakeRunner().run('a', args, () => {})).rejects.toContain(flag);
  });

  it('lists made-up extractors, some marked broken', async () => {
    const { events, on } = collect();
    await createFakeRunner().run('a', [...ISO, '--list-extractors'], on);
    await vi.runAllTimersAsync();
    const lines = events.flatMap((e) => (e.type === 'line' ? [e.text] : []));
    expect(lines.length).toBeGreaterThan(100);
    expect(lines).toContain('7reel (CURRENTLY BROKEN)');
    expect(last(events)).toEqual({ type: 'exit', code: 0, cancelled: false });
  });

  it('-J prints one JSON line on stdout and exits 0', async () => {
    const { events, on } = collect();
    await createFakeRunner().run('a', [...ISO, '-J', '--no-playlist', 'https://example.com/v/1'], on);
    await vi.runAllTimersAsync();
    const lines = events.flatMap((e) => (e.type === 'line' ? [e] : []));
    expect(lines).toHaveLength(1);
    expect(lines[0].stream).toBe('stdout');
    expect(JSON.parse(lines[0].text)).toMatchObject({ _type: 'video', title: 'Sample Clip', duration: 212 });
    expect(last(events)).toEqual({ type: 'exit', code: 0, cancelled: false });
  });

  it('a livestream url reports ffmpeg stats on stderr and no DLP| lines until the end', async () => {
    const { events, on } = collect();
    await createFakeRunner().run('a', download('https://example.com/livestream'), on);
    await vi.runAllTimersAsync();
    const texts = events.flatMap((e) => (e.type === 'line' ? [e] : []));
    const stats = texts.filter((e) => e.stream === 'stderr' && e.text.startsWith('frame='));
    expect(stats).toHaveLength(20);
    expect(texts.filter((e) => e.text.startsWith('DLP|'))).toHaveLength(1);
    expect(last(events)).toEqual({ type: 'exit', code: 0, cancelled: false });
  });

  it('rejects a duplicate id while the first job runs, and accepts it after exit', async () => {
    const r = createFakeRunner();
    await r.run('a', download(), () => {});
    await expect(r.run('a', download(), () => {})).rejects.toContain('duplicate job id');
    await vi.runAllTimersAsync();
    await expect(r.run('a', download(), () => {})).resolves.toBeUndefined();
  });

  it('cancel stops output and the cancelled exit arrives after cancel resolves', async () => {
    const r = createFakeRunner();
    const { events, on } = collect();
    await r.run('a', download(), on);
    await vi.advanceTimersByTimeAsync(1000);
    const before = events.length;
    expect(await r.cancel('a')).toBe(true);
    expect(events.length).toBe(before);
    expect(await r.cancel('a')).toBe(false);
    await vi.runAllTimersAsync();
    expect(events.slice(before)).toEqual([{ type: 'exit', code: 1, cancelled: true }]);
  });

  it('cancel of an unknown id is false', async () => {
    expect(await createFakeRunner().cancel('nope')).toBe(false);
  });

  it('cancelAll counts running jobs only', async () => {
    const r = createFakeRunner();
    await r.run('a', download(), () => {});
    await r.run('b', download(), () => {});
    await r.run('c', download(), () => {});
    await r.cancel('c');
    expect(await r.cancelAll()).toBe(2);
    await vi.runAllTimersAsync();
    expect(await r.cancelAll()).toBe(0);
  });

  it.each([
    ['members-only', 'members only'],
    ['removed', 'does not exist'],
  ])('a %s url fails with an ERROR line on stderr', async (marker, text) => {
    const { events, on } = collect();
    await createFakeRunner().run('a', download(`https://example.com/${marker}`), on);
    await vi.runAllTimersAsync();
    const stderr = events.filter((e) => e.type === 'line' && e.stream === 'stderr');
    expect(stderr).toHaveLength(1);
    expect(stderr[0]).toMatchObject({ text: expect.stringContaining(text) });
    expect(last(events)).toEqual({ type: 'exit', code: 1, cancelled: false });
  });

  it('a slow url takes longer than a normal one', async () => {
    const r = createFakeRunner();
    const normal = collect();
    const slow = collect();
    await r.run('a', download(), normal.on);
    await r.run('b', download('https://example.com/slow'), slow.on);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(last(normal.events)?.type).toBe('exit');
    expect(last(slow.events)?.type).not.toBe('exit');
  });
});
