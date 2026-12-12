import type { Installed, Release } from '../shared/events';

export const hasUpdate = (installed: Installed | null, latest: Release) =>
  installed === null || installed.digest !== latest.digest;
