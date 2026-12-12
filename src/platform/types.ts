import type { Dep, DepEvent, DepStatus, Release, RunEvent, Tool } from '../shared/events';
import type { AppPaths } from '../shared/paths';

export interface Platform {
  kind: 'tauri' | 'fake';
  paths(): Promise<AppPaths>;
  runner: RunnerApi;
  deps: DepsApi;
}

/** Rejections carry a string, as Tauri's invoke does. */
export interface RunnerApi {
  /** Resolves once the process is spawned; output and the exit arrive through onEvent. */
  run(id: string, args: string[], onEvent: (ev: RunEvent) => void, tool?: Tool): Promise<void>;
  cancel(id: string): Promise<boolean>;
  cancelAll(): Promise<number>;
}

export interface DepsApi {
  status(): Promise<DepStatus[]>;
  install(dep: Dep, onEvent: (ev: DepEvent) => void): Promise<Release>;
  latest(dep: Dep): Promise<Release>;
}
