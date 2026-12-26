import { type Lang, LANGS } from '../shared/msg';
import { DEFAULT_PRESET_ID } from './args/presets';

export type Skin = 'dark' | 'warm' | 'neutral';

export interface Settings {
  downloadLimit: number;
  prefetchLimit: number;
  videoDir: string;
  musicDir: string;
  notifyOnDone: boolean;
  skin: Skin | 'system';
  language: Lang | 'system';
  prefetch: boolean;
  pickFirst: boolean;
  /** Skip unavailable fragments from the start instead of aborting and auto-resuming (round6 N2). */
  autoSkipFragments: boolean;
  /** May name a deleted custom preset. The queue falls back to the default when it does. */
  queuePresetId: string;
  lastDepsCheck: number | null;
  lastAppCheck: number | null;
}

type Check<T> = (v: unknown) => v is T;

const intIn =
  (min: number, max: number): Check<number> =>
  (v): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const oneOf =
  <T extends string>(...xs: T[]): Check<T> =>
  (v): v is T =>
    typeof v === 'string' && (xs as string[]).includes(v);
const isBool: Check<boolean> = (v): v is boolean => typeof v === 'boolean';
const nonEmpty: Check<string> = (v): v is string => typeof v === 'string' && v.trim() !== '';
const timeOrNull: Check<number | null> = (v): v is number | null =>
  v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);

export const LIMITS = { downloadLimit: [1, 5], prefetchLimit: [1, 6] } as const;

const CHECKS: { [K in keyof Settings]: Check<Settings[K]> } = {
  downloadLimit: intIn(...LIMITS.downloadLimit),
  prefetchLimit: intIn(...LIMITS.prefetchLimit),
  videoDir: nonEmpty,
  musicDir: nonEmpty,
  notifyOnDone: isBool,
  skin: oneOf('dark', 'warm', 'neutral', 'system'),
  language: oneOf(...LANGS, 'system'),
  prefetch: isBool,
  pickFirst: isBool,
  autoSkipFragments: isBool,
  queuePresetId: nonEmpty,
  lastDepsCheck: timeOrNull,
  lastAppCheck: timeOrNull,
};

const KEYS = Object.keys(CHECKS) as (keyof Settings)[];

/** The two folders come from the OS, so the caller supplies them. */
export const defaultSettings = (dirs: { videoDir: string; musicDir: string }): Settings => ({
  downloadLimit: 2,
  prefetchLimit: 3,
  videoDir: dirs.videoDir,
  musicDir: dirs.musicDir,
  notifyOnDone: true,
  skin: 'system',
  language: 'system',
  prefetch: true,
  pickFirst: false,
  autoSkipFragments: true,
  queuePresetId: DEFAULT_PRESET_ID,
  lastDepsCheck: null,
  lastAppCheck: null,
});

export type SystemTheme = 'light' | 'dark';

/** components.md §7.3: following the system maps light to warm. */
export const resolveSkin = (skin: Settings['skin'], system: SystemTheme): Skin =>
  skin !== 'system' ? skin : system === 'dark' ? 'dark' : 'warm';

/** `system` is a BCP 47 tag. Any Chinese gets Simplified, every other language English. */
export const resolveLang = (language: Settings['language'], system: string): Lang =>
  language !== 'system' ? language : /^zh\b/i.test(system) ? 'zh-Hans' : 'en';

function decode(raw: string | undefined): unknown {
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** Each value is stored as JSON. Unknown keys are dropped; missing or invalid values fall back to `base`. */
export function parseSettings(raw: Record<string, string>, base: Settings): Settings {
  const out = { ...base };
  for (const k of KEYS) {
    const v = decode(raw[k]);
    if (CHECKS[k](v)) (out as Record<keyof Settings, unknown>)[k] = v;
  }
  return out;
}

/** Throws on the first invalid value so a bad patch never reaches the database. */
export function encodeSettings(patch: Partial<Settings>): [key: string, value: string][] {
  const out: [string, string][] = [];
  for (const k of KEYS) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (!CHECKS[k](v)) throw new Error(`invalid setting ${k}: ${JSON.stringify(v)}`);
    out.push([k, JSON.stringify(v)]);
  }
  return out;
}
