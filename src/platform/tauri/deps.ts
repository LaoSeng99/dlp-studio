import { Channel, invoke } from '@tauri-apps/api/core';
import type { Dep, DepEvent, DepStatus, Release } from '../../shared/events';
import type { DepsApi } from '../types';

export const depsStatus = (): Promise<DepStatus[]> => invoke('deps_status');

export function installDep(dep: Dep, onEvent: (ev: DepEvent) => void): Promise<Release> {
  const channel = new Channel<DepEvent>();
  channel.onmessage = onEvent;
  return invoke('deps_install', { dep, onEvent: channel });
}

export const latestDep = (dep: Dep): Promise<Release> => invoke('deps_latest', { dep });

export const tauriDeps: DepsApi = { status: depsStatus, install: installDep, latest: latestDep };
