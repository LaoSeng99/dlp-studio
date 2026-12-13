import { open } from '@tauri-apps/plugin-dialog';
import type { DialogApi } from '../types';

export const tauriDialog: DialogApi = {
  async pickFolder(initial) {
    const picked = await open({ directory: true, multiple: false, defaultPath: initial });
    return typeof picked === 'string' ? picked : null;
  },
};
