import type { FormatChoice } from '../../core/formats';
import { freeName } from '../../core/listSync';
import { msg } from '../../shared/msg';
import type { Slice } from '../types';

export const PICKED_TOAST = msg('picker.applied');
export const STARTED_TOAST = msg('picker.alreadyStarted');

export interface PickerSlice {
  /** The task whose format picker is open. It cannot start until the picker closes. */
  picker: { taskId: string } | null;
  openPicker(id: string): void;
  applyPicker(choice: FormatChoice): void;
  /** Without a pick: a queued task goes on as it was, one waiting for a format keeps waiting. */
  closePicker(): void;
  /** Takes the whole playlist the open task's link names: the new-list window opens over the picker, filled in (round3 F2). */
  playlistToList(presetId: string): void;
}

export const createPickerSlice: Slice<PickerSlice> = (set, get, { pools }) => {
  const leave = (): string | null => {
    const id = get().picker?.taskId ?? null;
    if (id !== null) set({ picker: null });
    return id;
  };
  const release = (id: string) => {
    if (get().tasks[id]?.status === 'queued') pools.download.release(id);
  };

  return {
    picker: null,

    openPicker(id) {
      get().closePicker();
      const t = get().tasks[id];
      if (t?.status === 'running') get().showToast(STARTED_TOAST);
      if (!t?.streams || (t.status !== 'queued' && t.status !== 'awaiting-format')) return;
      if (!pools.download.hold(id)) return get().showToast(STARTED_TOAST);
      set({ picker: { taskId: id } });
      get().lookupPlaylist(id);
    },

    applyPicker(choice) {
      const id = leave();
      if (id === null) return;
      if (get().chooseFormat(id, choice)) get().showToast(PICKED_TOAST);
      release(id);
    },

    closePicker() {
      const id = leave();
      if (id !== null) release(id);
    },

    playlistToList(presetId) {
      const { picker, playlists, lists } = get();
      const p = picker && playlists[picker.taskId];
      if (p?.state !== 'ok') return;
      const name = freeName(p.name, Object.values(lists).map((l) => l.name));
      get().openNewList({ draft: { name, presetId, urls: p.url }, replaces: picker!.taskId });
    },
  };
};
