import { type Msg, msg } from '../shared/msg';
import { RATE_RE } from './args/build';
import { DEFAULT_PRESET_ID, defaultOptions, SCENES } from './args/presets';
import type { Preset, PresetOptions, SceneId } from './args/types';

/** `playlist_index` is left out: a single download has none, and a list has its own template. */
export const OUTPUT_TEMPLATES = ['%(title)s.%(ext)s', '%(uploader)s/%(title)s.%(ext)s', '%(uploader)s/%(upload_date)s - %(title)s.%(ext)s'] as const;

export const SPONSOR_CHOICES: readonly (readonly [string, Msg])[] = [['default', msg('presets.sponsorDefault')], ['sponsor', msg('presets.sponsorOnly')], ['all', msg('presets.sponsorAll')]];

/** From `--list-impersonate-targets`. */
export const IMPERSONATE_CHOICES: readonly (readonly [string, Msg])[] = [['chrome:windows', msg('presets.impersonateChrome')], ['firefox', 'Firefox'], ['safari:macos', 'Safari · macOS']];

export const FRAGMENTS = { min: 1, max: 16 } as const;

const LANGS_RE = /^-?[\w.*-]+(,-?[\w.*-]+)*$/;

/** What the user typed as yt-dlp takes it, or why it cannot be used. '' is no limit. */
export function readLimitRate(raw: string): { value: string } | { problem: Msg } {
  const v = raw.trim().toUpperCase().replace(/(I?B)?(\/S)?$/, '');
  if (v === '' || Number.parseFloat(v) === 0) return { value: '' };
  return RATE_RE.test(v) ? { value: v } : { problem: msg('presets.badRate') };
}

/** Blank goes back to the default list. */
export function readSubLangs(raw: string): { value: string } | { problem: Msg } {
  const v = raw.split(/[,，\s]+/).filter(Boolean).join(',');
  if (v === '') return { value: defaultOptions().subLangs };
  return LANGS_RE.test(v) ? { value: v } : { problem: msg('presets.badLangs') };
}

type Check<T> = (v: unknown) => v is T;
const isBool: Check<boolean> = (v): v is boolean => typeof v === 'boolean';
const nullOr =
  (known: readonly (readonly [string, Msg])[]): Check<string | null> =>
  (v): v is string | null =>
    v === null || known.some(([k]) => k === v);

const CHECKS: { [K in keyof PresetOptions]: Check<PresetOptions[K]> } = {
  embedMetadata: isBool,
  embedThumbnail: isBool,
  embedChapters: isBool,
  embedSubs: isBool,
  subLangs: (v): v is string => v === '' || (typeof v === 'string' && LANGS_RE.test(v)),
  autoSubs: isBool,
  sponsorblockRemove: nullOr(SPONSOR_CHOICES),
  splitChapters: isBool,
  concurrentFragments: (v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= FRAGMENTS.min && v <= FRAGMENTS.max,
  limitRate: (v): v is string => v === '' || (typeof v === 'string' && RATE_RE.test(v)),
  impersonate: nullOr(IMPERSONATE_CHOICES),
  hlsUseMpegts: isBool,
  outputTemplate: (v): v is string => (OUTPUT_TEMPLATES as readonly unknown[]).includes(v),
  trimTitle: isBool,
};

/** Unknown keys are dropped and bad values fall back one by one, so a new switch needs no migration and no row can break buildArgs. */
export function parseOptions(json: string): PresetOptions {
  const out = defaultOptions();
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return out;
  }
  if (typeof raw !== 'object' || raw === null) return out;
  for (const k of Object.keys(CHECKS) as (keyof PresetOptions)[]) {
    const v = (raw as Record<string, unknown>)[k];
    if (CHECKS[k](v)) (out as unknown as Record<string, unknown>)[k] = v;
  }
  return out;
}

export function presetOfRow(r: { id: string; name: string; base: string; optsJson: string }): Preset {
  const base = Object.keys(SCENES).includes(r.base) ? (r.base as SceneId) : DEFAULT_PRESET_ID;
  return { id: r.id, name: r.name, builtin: false, base, opts: parseOptions(r.optsJson) };
}

export function presetNameProblem(name: string, others: string[]): Msg | null {
  const n = name.trim();
  if (!n) return msg('presets.nameRequired');
  return others.includes(n) ? msg('presets.nameTaken', { name: n }) : null;
}

/** `<prefix><name>`, numbered when taken. Copying a copy does not repeat the prefix, whichever language it was made in. */
export function copyName(name: string, taken: string[], prefix: string, prefixes: string[]): string {
  const old = prefixes.find((p) => name.startsWith(p)) ?? '';
  const stem = `${prefix}${name.slice(old.length).replace(/ \d+$/, '')}`;
  let out = stem;
  for (let n = 2; taken.includes(out); n++) out = `${stem} ${n}`;
  return out;
}