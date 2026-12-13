import { type Slice, errText } from '../types';

export const TOAST_MS = 1700;

export interface UiSlice {
  toast: { id: number; text: string } | null;
  showToast(text: string): void;
  /** Null when the user cancels or the dialog fails; a failure also shows a toast. */
  pickFolder(initial?: string): Promise<string | null>;
}

export const createUiSlice: Slice<UiSlice> = (set, get, { platform }) => {
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    toast: null,
    showToast(text) {
      const id = ++seq;
      if (timer !== null) clearTimeout(timer);
      set({ toast: { id, text } });
      timer = setTimeout(() => {
        timer = null;
        if (get().toast?.id === id) set({ toast: null });
      }, TOAST_MS);
    },
    async pickFolder(initial) {
      try {
        return await platform.dialog.pickFolder(initial);
      } catch (e) {
        get().showToast(`没能打开选择文件夹的窗口：${errText(e)}`);
        return null;
      }
    },
  };
};
