import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '../i18n';
import { flatten } from '../core/args/build';
import { presetShort } from '../core/queue';
import { createFakePlatform, type FakePlatform } from '../platform/fake';
import { createAppStore } from '.';
import { presetFor } from './slices/presets';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

async function setup(platform: FakePlatform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' })) {
  const run = vi.spyOn(platform.runner, 'run');
  const store = createAppStore(platform);
  await store.app.getState().bootstrap();
  await vi.advanceTimersByTimeAsync(0);
  const toasts: string[] = [];
  store.app.subscribe((s, p) => {
    if (s.toast && s.toast !== p.toast) toasts.push(s.toast.text);
  });
  return { platform, run, toasts, s: () => store.app.getState() };
}
const saveSoon = () => vi.advanceTimersByTimeAsync(300);

describe('presets slice', () => {
  it('copies, edits and renames; edits show at once, land in one write and survive a restart', async () => {
    const { s, platform } = await setup();
    const upsert = vi.spyOn(platform.db.presets, 'upsert');
    const id = s().copyPreset('video-compat');
    expect(s().myPresets).toMatchObject([{ id, name: '我的 · 视频·车机兼容', base: 'video-compat', builtin: false }]);
    s().setPresetOptions(id, { embedMetadata: true });
    s().setPresetOptions(id, { concurrentFragments: 4 });
    s().setPresetBase(id, 'video-best');
    expect(s().renamePreset(id, ' 车机加字幕 ')).toBeNull();
    expect(presetFor(s(), id)).toMatchObject({ name: '车机加字幕', base: 'video-best', opts: { embedMetadata: true, concurrentFragments: 4 } });
    expect(upsert).not.toHaveBeenCalled();
    await saveSoon();
    expect(upsert).toHaveBeenCalledTimes(1);

    const again = await setup(platform);
    expect(again.s().myPresets).toEqual(s().myPresets);
  });

  it('refuses an empty name and one another preset has, built-in ones too', async () => {
    const { s } = await setup();
    const a = s().copyPreset('video-best');
    const b = s().copyPreset('video-best');
    expect(presetFor(s(), b).name).toBe('我的 · 视频·最高画质 2');
    expect(tr(s().renamePreset(a, '  ')!)).toBe('填一个名字');
    expect(tr(s().renamePreset(a, tr(presetFor(s(), b).name))!)).toContain('已经有叫');
    expect(tr(s().renamePreset(a, '视频·车机兼容')!)).toContain('已经有叫');
    expect(s().renamePreset(a, tr(presetFor(s(), a).name))).toBeNull();
  });

  it('a built-in preset cannot be changed', async () => {
    const { s } = await setup();
    s().setPresetOptions('video-best', { embedMetadata: true });
    s().setPresetBase('video-best', 'music-best');
    expect(presetFor(s(), 'video-best')).toMatchObject({ base: 'video-best', opts: { embedMetadata: false } });
    expect(await s().deletePreset('video-best')).toBe(false);
  });

  it('closing the window writes an edit still waiting', async () => {
    const { s, platform } = await setup();
    s().copyPreset('video-best');
    await s().requestClose();
    expect(await platform.db.presets.list()).toHaveLength(1);
  });

  it('a failed save says so and is tried again with the next edit', async () => {
    const { s, platform, toasts } = await setup();
    vi.spyOn(platform.db.presets, 'upsert').mockRejectedValueOnce('disk full');
    const id = s().copyPreset('video-best');
    await saveSoon();
    expect(toasts).toContain('预设没能保存：disk full');
    const other = s().copyPreset('music-best');
    await saveSoon();
    expect((await platform.db.presets.list()).map((p) => p.id).sort()).toEqual([id, other].sort());
  });

  it('a pasted link uses the preset; later edits and a delete leave the queued task alone', async () => {
    const { s, run } = await setup();
    const id = s().copyPreset('music-best');
    s().setPresetOptions(id, { embedMetadata: true });
    await s().updateSettings({ queuePresetId: id, downloadLimit: 1 });
    s().addFromText('https://example.com/v/slow https://example.com/v/two');
    await vi.advanceTimersByTimeAsync(0);
    const two = s().order[1];
    expect(s().tasks[two].kind).toBe('music');
    s().setPresetBase(id, 'video-best');
    s().setPresetOptions(id, { embedMetadata: false });
    expect(await s().deletePreset(id)).toBe(true);
    expect(s().settings.queuePresetId).toBe('video-best');
    expect(tr(presetShort(s().tasks[two]))).toBe('我的 · 音乐·最高音质');
    await vi.runAllTimersAsync();
    const args = run.mock.calls.find(([x]) => x === two)![1];
    expect(args).toEqual(flatten(s().tasks[two].segments!));
    expect(args).toContain('--embed-metadata');
    expect(args).toContain('-x');
  });

  it('deleting moves the lists that use it to its base before the row goes', async () => {
    const { s, platform, toasts } = await setup();
    const id = s().copyPreset('music-compat');
    await saveSoon();
    await s().createList({ name: '歌', presetId: id, dir: '', dirTouched: false, urls: '' });
    const list = s().currentListId!;
    expect(s().lists[list].outputDir).toBe('C:\\Users\\fake\\Music\\歌');
    const remove = vi.spyOn(platform.db.presets, 'remove').mockImplementationOnce(async () => {
      expect((await platform.db.lists.load()).lists[0].presetId).toBe('music-compat');
      throw 'locked';
    });
    expect(await s().deletePreset(id)).toBe(false);
    expect(s().myPresets).toHaveLength(1);
    expect(toasts).toContain('没能删除预设：locked');
    s().setPresetOptions(id, { trimTitle: true });
    expect(await s().deletePreset(id)).toBe(true);
    await saveSoon();
    expect(remove).toHaveBeenCalledTimes(2);
    expect(await platform.db.presets.list()).toEqual([]);
    expect(s().lists[list].presetId).toBe('music-compat');
  });

  it('keeps the preset when a list that uses it cannot be saved', async () => {
    const { s, platform } = await setup();
    const id = s().copyPreset('music-compat');
    await s().createList({ name: '歌', presetId: id, dir: '', dirTouched: false, urls: '' });
    vi.spyOn(platform.db.lists, 'update').mockRejectedValueOnce('locked');
    expect(await s().deletePreset(id)).toBe(false);
    expect(s().myPresets).toHaveLength(1);
  });

  it.each([[true, '缺 1 个片段'], [false, '缺 1 个片段（约 2 秒）']])('SponsorBlock on YouTube (%s): what it cut is not counted as missing', async (on, reason) => {
    const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' });
    const real = platform.runner.run.bind(platform.runner);
    platform.runner.run = (id, args, onEvent, tool) =>
      real(id, args, (ev) => onEvent(ev.type === 'line' ? { ...ev, text: ev.text.replace('"extractor_key":"Generic"', '"extractor_key":"Youtube"') } : ev), tool);
    const { s } = await setup(platform);
    const id = s().copyPreset('video-best');
    if (on) s().setPresetOptions(id, { sponsorblockRemove: 'default' });
    await s().updateSettings({ queuePresetId: id });
    s().addFromText('https://example.com/v/fragment-gap');
    await vi.runAllTimersAsync();
    expect(tr(Object.values(s().tasks)[0].gap?.reason ?? '')).toBe(reason);
  });
});
