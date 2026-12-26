import type { Platform } from './types';

export type { Platform } from './types';

/** `vite --mode fake` selects the fake; any other build folds the branch away so fake/ never ships. */
export async function loadPlatform(): Promise<Platform> {
  if (import.meta.env.MODE === 'fake') {
    const { createFakePlatform } = await import('./fake');
    const query = new URLSearchParams(location.search);
    return createFakePlatform({ scenario: query.get('scenario'), language: query.get('lang') ?? undefined });
  }
  const { createTauriPlatform } = await import('./tauri');
  return createTauriPlatform();
}
