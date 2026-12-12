import { type ReactNode, createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { AppState, AppStore } from '.';
import type { ProgressState } from './progress';

const Ctx = createContext<AppStore | null>(null);

export function StoreProvider({ store, children }: { store: AppStore; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

function useAppStore(): AppStore {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider is missing');
  return s;
}

export const useApp = <T,>(selector: (s: AppState) => T): T => useStore(useAppStore().app, selector);

export const useProgress = <T,>(selector: (s: ProgressState) => T): T => useStore(useAppStore().progress.store, selector);

type ActionKeys = { [K in keyof AppState]: AppState[K] extends (...a: never[]) => unknown ? K : never }[keyof AppState];
export type Actions = Pick<AppState, ActionKeys>;

/** Actions are created once per store, so the returned functions keep their identity across renders. */
export const useActions = (): Actions => useAppStore().app.getState();
