import { tr } from '../../i18n';
import { type Msg, msg } from '../../shared/msg';
import { type Slice, errText } from '../types';

export const TOAST_MS = 1700;

/** The bottom command sheet: the next paste's command, one task's commands, or what each channel of a list runs. */
export type Sheet = { kind: 'queue' } | { kind: 'task' | 'list'; id: string };

export interface UiSlice {
  sheet: Sheet | null;
  openSheet(s: Sheet): void;
  closeSheet(): void;
  toast: { id: number; text: string } | null;
  showToast(m: Msg): void;
  /** Null when the user cancels or the dialog fails; a failure also shows a toast. */
  pickFolder(initial?: string): Promise<string | null>;
}

export const createUiSlice: Slice<UiSlice> = (set, get, { platform }) => {
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    sheet: null,
    openSheet: (sheet) => set({ sheet }),
    closeSheet: () => set({ sheet: null }),
    toast: null,
    showToast(m) {
      const id = ++seq;
      if (timer !== null) clearTimeout(timer);
      set({ toast: { id, text: tr(m) } });
      timer = setTimeout(() => {
        timer = null;
        if (get().toast?.id === id) set({ toast: null });
      }, TOAST_MS);
    },
    async pickFolder(initial) {
      try {
        return await platform.dialog.pickFolder(initial);
      } catch (e) {
        get().showToast(msg('toast.folderDialog', { why: errText(e) }));
        return null;
      }
    },
  };
};
