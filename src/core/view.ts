import type { DepStatus } from '../shared/events';

export type View = 'queue' | 'lists' | 'history' | 'presets' | 'platforms' | 'settings' | 'setup';

export const needsSetup = (status: DepStatus[]): boolean => status.some((s) => !s.installed);
