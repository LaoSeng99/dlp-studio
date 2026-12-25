import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildArgs, flatten } from '../core/args/build';
import { defaultSettings, encodeSettings, parseSettings } from '../core/settings';
import { BUILTIN_PRESETS } from '../core/args/presets';
import type { SceneId } from '../core/args/types';
import { type ParsedLine, parseLine } from '../core/runner/parse';
import { createFakePlatform } from '../platform/fake';
import type { RunEvent } from '../shared/events';

const PATHS = { bin: 'C:\\fake\\bin', cache: 'C:\\fake\\cache', outputDir: 'D:\\Videos', archivesDir: 'C:\\fake\\archives' };

const last = <T,>(a: T[]): T | undefined => a[a.length - 1];

const argsFor =(base: SceneId, url = 'https://example.com/watch?v=cc-sample') =>
  flatten(buildArgs({ kind: 'single', url }, BUILTIN_PRESETS.find((p) => p.base === base)!, PATHS));

async function runToExit(args: string[]) {
  const { runner } = createFakePlatform();
  const events: RunEvent[] = [];
  await runner.run('t1', args, (ev) => events.push(ev));
  await vi.runAllTimersAsync();
  const parsed: ParsedLine[] = events.flatMap((ev) => (ev.type === 'line' ? [parseLine(ev.text)] : []));
  return { events, parsed };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('fake runner through the real parser', () => {
  it('a merged video download yields progress, Merger and the final file', async () => {
    const { events, parsed } = await runToExit(argsFor('video-compat'));
    expect(last(events)).toEqual({ type: 'exit', code: 0, cancelled: false });
    const kinds = new Set(parsed.map((p) => p.kind));
    expect(kinds).toEqual(new Set(['meta', 'formats', 'progress', 'postprocess', 'file', 'log']));
    const ids = parsed.flatMap((p) => (p.kind === 'progress' ? [p.formatId] : []));
    expect([...new Set(ids)]).toEqual(['137', '140']);
    const fmts = parsed.find((p) => p.kind === 'formats');
    expect(fmts?.kind === 'formats' && fmts.formats.map((f) => f.formatId)).toEqual(['137', '140']);
    expect(parsed.filter((p) => p.kind === 'postprocess').map((p) => p.postprocessor)).toEqual(['Merger', 'Merger', 'MoveFiles', 'MoveFiles']);
    expect(parsed.filter((p) => p.kind === 'file')).toEqual([{ kind: 'file', path: 'D:\\Videos\\Sample Clip.mp4' }]);
    const filenames = new Set(parsed.flatMap((p) => (p.kind === 'progress' ? [p.filename] : [])));
    expect(filenames.size).toBe(2);
  });

  it('an audio preset extracts instead of merging', async () => {
    const { parsed } = await runToExit(argsFor('music-compat'));
    expect(parsed.filter((p) => p.kind === 'postprocess').map((p) => p.postprocessor)).toEqual(['ExtractAudio', 'ExtractAudio', 'MoveFiles', 'MoveFiles']);
    expect(parsed.find((p) => p.kind === 'file')).toEqual({ kind: 'file', path: 'D:\\Videos\\Sample Clip.mp3' });
  });

  it('progress percent climbs to 100 and keeps every field numeric', async () => {
    const { parsed } = await runToExit(argsFor('video-best'));
    const progress = parsed.flatMap((p) => (p.kind === 'progress' ? [p] : []));
    expect(last(progress)?.percent).toBe(100);
    for (const p of progress) {
      expect([p.downloadedBytes, p.totalBytes, p.speed, p.eta, p.percent].every((v) => typeof v === 'number')).toBe(true);
    }
  });

  it('settings round-trip through core encoding and the fake database', async () => {
    vi.useRealTimers();
    const { db } = createFakePlatform({ sqlJs: () => initSqlJs() });
    const base = defaultSettings({ videoDir: 'C:\\V', musicDir: 'C:\\M' });
    for (const [k, v] of encodeSettings({ downloadLimit: 4, skin: 'neutral' })) await db.settings.set(k, v);
    expect(parseSettings(await db.settings.getAll(), base)).toEqual({ ...base, downloadLimit: 4, skin: 'neutral' });
  });

  it('accepts the isolation args core builds', async () => {
    const { runner } = createFakePlatform();
    await expect(runner.run('t1', argsFor('video-best'), () => {})).resolves.toBeUndefined();
  });
});
