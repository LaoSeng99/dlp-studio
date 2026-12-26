import { isolationArgs } from '../../core/args/build';
import { humanizeError } from '../../core/outcome';
import { type Extractor, parseExtractors } from '../../core/platforms';
import { tr } from '../../i18n';
import { errText, type Slice } from '../types';

export interface PlatformsSlice {
  /** What yt-dlp's `--list-extractors` said, and which yt-dlp said it. Not kept across restarts. */
  extractors: { version: string | null; list: Extractor[] } | null;
  extractorsError: string | null;
  /** Asks yt-dlp once per version; outside the pools, as it ends in about a second. */
  loadExtractors(): Promise<void>;
}

export const createPlatformsSlice: Slice<PlatformsSlice> = (set, get, { platform }) => {
  let loading: Promise<void> | null = null;

  const list = () =>
    new Promise<string[]>((resolve, reject) => {
      const { paths } = get();
      if (!paths) return reject('the app has not booted yet');
      const args = [...isolationArgs({ bin: paths.bin, cache: paths.cache, outputDir: '', archivesDir: paths.archives }), '--list-extractors'];
      const stdout: string[] = [];
      let last = '';
      platform.runner
        .run('list-extractors', args, (ev) => {
          if (ev.type === 'line') {
            if (ev.stream === 'stdout') stdout.push(ev.text);
            else last = ev.text;
          } else if (ev.code === 0 && stdout.length > 0) resolve(stdout);
          else reject(last || tr(humanizeError([], ev.code).message));
        })
        .catch(reject);
    });

  return {
    extractors: null,
    extractorsError: null,
    loadExtractors() {
      const version = get().deps['yt-dlp'].status?.version?.tag ?? null;
      const have = get().extractors;
      if (have && have.version === version) return Promise.resolve();
      loading ??= list()
        .then((lines) => set({ extractors: { version, list: parseExtractors(lines) }, extractorsError: null }))
        .catch((e) => set({ extractorsError: errText(e) }))
        .finally(() => (loading = null));
      return loading;
    },
  };
};
