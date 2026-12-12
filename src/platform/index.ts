import type { Platform } from './types';

export type { Platform } from './types';

/** `vite --mode fake` selects the fake; any other build folds the branch away so fake/ never ships. */
export async function loadPlatform(): Promise<Platform> {
  if (import.meta.env.MODE === 'fake') {
    const { createFakePlatform } = await import('./fake');
    return createFakePlatform({ scenario: new URLSearchParams(location.search).get('scenario') });
  }
  const { createTauriPlatform } = await import('./tauri');
  return createTauriPlatform();
}
