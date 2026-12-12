import type { Slice } from '../types';

export const TOAST_MS = 1700;

export interface UiSlice {
  toast: { id: number; text: string } | null;
  showToast(text: string): void;
}

export const createUiSlice: Slice<UiSlice> = (set, get) => {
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
  };
};
