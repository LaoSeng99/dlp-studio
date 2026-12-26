import { BUILTIN_PRESETS, DEFAULT_PRESET_ID } from '../../core/args/presets';
import type { Preset, PresetOptions, SceneId } from '../../core/args/types';
import { copyName, presetNameProblem, presetOfRow as fromRow } from '../../core/presetOptions';
import { kindOfPreset } from '../../core/queue';
import { inEveryLang, t, tr } from '../../i18n';
import type { HistoryItem } from '../../shared/history';
import { type Msg, msg } from '../../shared/msg';
import { type AppState, errText, type Slice } from '../types';

export const PRESET_COPIED_TOAST = msg('toast.presetCopied');
export const PRESET_DELETED_TOAST = msg('toast.presetDeleted');

export interface PresetsSlice {
  /** The user's own presets, oldest first. */
  myPresets: Preset[];
  loadPresets(): Promise<void>;
  /** Returns the copy's id. */
  copyPreset(id: string): string;
  /** Returns why it refused, or null. */
  renamePreset(id: string, name: string): Msg | null;
  setPresetBase(id: string, base: SceneId): void;
  /** Values must already be valid (core/presetOptions.ts). Queued tasks keep the options they were added with. */
  setPresetOptions(id: string, patch: Partial<PresetOptions>): void;
  /** Lists and the queue that use it move to its built-in base first. False when that or the delete failed. */
  deletePreset(id: string): Promise<boolean>;
  /** Writes edits still waiting for the debounce. */
  flushPresets(): Promise<void>;
}

/** An id that is gone falls back to the default. */
export const presetFor = (a: Pick<AppState, 'myPresets'>, id: string): Preset =>
  BUILTIN_PRESETS.find((p) => p.id === id) ?? a.myPresets.find((p) => p.id === id) ?? BUILTIN_PRESETS.find((p) => p.id === DEFAULT_PRESET_ID)!;

/** The preset a history row used. Once that is deleted, a song must not come back as a video. */
export function presetOfRow(a: Pick<AppState, 'myPresets'>, h: Pick<HistoryItem, 'presetId' | 'kind'>): Preset {
  const p = presetFor(a, h.presetId);
  return p.id === h.presetId || kindOfPreset(p.base) === h.kind ? p : presetFor(a, `${h.kind}-compat` satisfies SceneId);
}

const SAVE_DELAY_MS = 300;

export const createPresetsSlice: Slice<PresetsSlice> = (set, get, { platform }) => {
  const db = platform.db.presets;
  const createdAt = new Map<string, number>();
  const dirty = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();
  const find = (id: string) => get().myPresets.find((p) => p.id === id);
  const names = (except?: string) => [...BUILTIN_PRESETS, ...get().myPresets].filter((p) => p.id !== except).map((p) => tr(p.name));

  const write = async () => {
    for (const id of [...dirty]) {
      dirty.delete(id);
      const p = find(id);
      if (!p) continue;
      try {
        await db.upsert({ id, name: tr(p.name), base: p.base, optsJson: JSON.stringify(p.opts), createdAt: createdAt.get(id) ?? 0 });
      } catch (e) {
        // Written again with the next edit, or when the window closes.
        dirty.add(id);
        get().showToast(msg('toast.presetNotSaved', { why: errText(e) }));
      }
    }
  };
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    chain = chain.then(write);
    return chain;
  };
  const touch = (id: string) => {
    dirty.add(id);
    timer ??= setTimeout(() => void flush(), SAVE_DELAY_MS);
  };
  const patch = (id: string, p: Partial<Preset>) => {
    if (!find(id)) return;
    set({ myPresets: get().myPresets.map((x) => (x.id === id ? { ...x, ...p } : x)) });
    touch(id);
  };

  return {
    myPresets: [],

    async loadPresets() {
      try {
        const rows = await db.list();
        for (const r of rows) createdAt.set(r.id, r.createdAt);
        set({ myPresets: rows.map(fromRow) });
      } catch (e) {
        get().showToast(msg('toast.presetsNotRead', { why: errText(e) }));
      }
    },

    copyPreset(from) {
      const p = presetFor(get(), from);
      const id = `p-${crypto.randomUUID()}`;
      createdAt.set(id, Date.now());
      const name = copyName(tr(p.name), names(), t('presets.copyPrefix'), inEveryLang('presets.copyPrefix'));
      set({ myPresets: [...get().myPresets, { id, name, builtin: false, base: p.base, opts: { ...p.opts } }] });
      touch(id);
      get().showToast(PRESET_COPIED_TOAST);
      return id;
    },

    renamePreset(id, raw) {
      const problem = presetNameProblem(raw, names(id));
      if (!problem && raw.trim() !== find(id)?.name) patch(id, { name: raw.trim() });
      return problem;
    },

    setPresetBase: (id, base) => patch(id, { base }),
    setPresetOptions(id, o) {
      const p = find(id);
      if (p) patch(id, { opts: { ...p.opts, ...o } });
    },

    async deletePreset(id) {
      const p = find(id);
      if (!p) return false;
      for (const l of Object.values(get().lists)) if (l.presetId === id && !(await get().setListPreset(l.id, p.base))) return false;
      if (get().settings.queuePresetId === id) await get().updateSettings({ queuePresetId: p.base });
      // In the chain, so a save already on its way cannot put the row back.
      const done = chain.then(async () => {
        await db.remove(id);
        set({ myPresets: get().myPresets.filter((x) => x.id !== id) });
      });
      chain = done.catch(() => {});
      try {
        await done;
      } catch (e) {
        get().showToast(msg('toast.presetNotDeleted', { why: errText(e) }));
        return false;
      }
      get().showToast(PRESET_DELETED_TOAST);
      return true;
    },

    flushPresets: flush,
  };
};
