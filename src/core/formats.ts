import { type Msg, msg } from '../shared/msg';
import type { SceneId } from './args/types';
import type { RequestedFormat } from './runner/parse';

export type Container = 'mp4' | 'mkv' | 'webm';
export type AudioOut = 'keep' | 'm4a' | 'mp3' | 'flac' | 'opus';
export type VideoCodec = 'avc1' | 'hevc' | 'vp9' | 'av01' | 'vp8' | 'other';
export type AudioCodec = 'opus' | 'aac' | 'other';
export type Tag = 'small' | 'compat' | 'hq' | 'slow';

export interface VideoStream {
  id: string;
  /** Standard tier (1080 for 1920x818 too); null when the site gives no size. */
  tier: number | null;
  /** `1080p60`, or `—` without a tier. */
  res: string;
  codec: VideoCodec;
  /** '' when the site does not say. */
  name: string;
  sizeBytes: number | null;
  tags: Tag[];
  /** Carries its own audio, so no audio stream is added. */
  muxed: boolean;
}

export interface AudioStream {
  id: string;
  codec: AudioCodec;
  name: string;
  kbps: number | null;
  /** Missing on tasks saved before 2026-12-25. */
  channels?: number | null;
  sizeBytes: number | null;
  tags: Tag[];
}

/** Best first. */
export interface StreamSet {
  video: VideoStream[];
  audio: AudioStream[];
}

/** `video` null is audio only; `audio` null is a video that brings its own audio or has none. Never both. */
export interface FormatChoice {
  video: string | null;
  audio: string | null;
  container: Container;
  audioOut: AudioOut;
  /** Index into RECS, or -1 when the user combined it. */
  rec: number;
  label: Msg;
}

type Obj = Record<string, unknown>;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

const TIERS = [144, 240, 360, 480, 720, 1080, 1440, 2160, 4320];

/** Letterboxed and portrait videos get the tier of the 16:9 frame they fill (stage4-formats.md #4). */
function tierOf(w: number | null, h: number | null): number | null {
  if (h === null) return null;
  const p = w === null ? h : Math.max(Math.min(w, h), (Math.max(w, h) * 9) / 16);
  return TIERS.find((t) => Math.abs(p - t) / t <= 0.03) ?? Math.round(p);
}

const VIDEO: [RegExp, VideoCodec, string][] = [
  [/^avc[13]/, 'avc1', 'H.264'],
  [/^(hev1|hvc1|h265|hevc)/, 'hevc', 'H.265'],
  [/^vp0?9/, 'vp9', 'VP9'],
  [/^av01/, 'av01', 'AV1'],
  [/^vp0?8/, 'vp8', 'VP8'],
];
const AUDIO: [RegExp, AudioCodec, string][] = [
  [/^opus/, 'opus', 'Opus'],
  [/^(mp4a\.40|aac)/, 'aac', 'AAC'],
  [/^ac-?3/, 'other', 'AC-3'],
  [/^e(c|ac)-?3/, 'other', 'E-AC-3'],
  [/^(mp3|mp4a\.(69|6b))/i, 'other', 'MP3'],
  [/^vorbis/, 'other', 'Vorbis'],
];

function codecOf<C>(raw: string | null, table: [RegExp, C, string][], other: C): { codec: C; name: string } {
  const hit = raw === null ? undefined : table.find(([re]) => re.test(raw));
  return hit ? { codec: hit[1], name: hit[2] } : { codec: other, name: raw?.split('.')[0] ?? '' };
}

/** The first of each key; input is best first, so that is the best one. */
function firstPer<T>(items: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((x) => {
    const k = key(x);
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

/** Reads `-J`'s `formats`, which yt-dlp sorts worst to best (docs/spikes/stage4-formats.md). */
export function streamsFromFormats(formats: unknown, durationSec?: number): StreamSet {
  const all = (Array.isArray(formats) ? formats : [])
    .filter((f): f is Obj => f !== null && typeof f === 'object' && str((f as Obj).format_id) !== null && (f as Obj).has_drm !== true)
    .reverse();
  const none = (v: unknown) => v === 'none';
  const sizeOf = (f: Obj) => {
    const kbps = num(f.tbr);
    const guess = kbps !== null && durationSec ? Math.round((kbps * 1000 * durationSec) / 8) : null;
    return num(f.filesize) ?? num(f.filesize_approx) ?? guess;
  };

  const only = all.filter((f) => !none(f.vcodec) && none(f.acodec));
  const muxed = only.length === 0;
  const pictures = muxed ? all.filter((f) => !none(f.vcodec) && !none(f.acodec)) : only;
  const video = firstPer(
    pictures.map((f): VideoStream => {
      const { codec, name } = codecOf(str(f.vcodec), VIDEO, 'other');
      const tier = tierOf(num(f.width), num(f.height));
      const fps = num(f.fps) ?? 0;
      const range = str(f.dynamic_range);
      return {
        id: str(f.format_id)!,
        tier,
        res: tier === null ? '—' : `${tier}p${fps > 32 ? Math.round(fps) : ''}`,
        codec,
        name: range && range !== 'SDR' ? `${name} HDR`.trim() : name,
        sizeBytes: sizeOf(f),
        tags: [],
        muxed,
      };
    }),
    (v) => (v.tier === null ? v.id : `${v.res} ${v.name}`),
  );
  const top = video[0]?.tier ?? null;
  for (const v of video) {
    const best = v.tier !== null && v.tier === top;
    if (best) v.tags.push('hq');
    if (v.codec === 'avc1') v.tags.push('compat');
    if (v.codec === 'av01') {
      if ((v.tier ?? 0) >= 2160) v.tags.push('slow');
      else if (!best) v.tags.push('small');
    }
  }

  let sounds = all.filter((f) => none(f.vcodec) && !none(f.acodec));
  // Each filter falls back to the full list, so an odd site never loses its only track.
  const keep = (p: (f: Obj) => boolean) => {
    const left = sounds.filter(p);
    if (left.length > 0) sounds = left;
  };
  keep((f) => str(f.acodec) !== null);
  keep((f) => !/\bDRC\b/.test(str(f.format_note) ?? ''));
  const language = str(sounds[0]?.language);
  keep((f) => str(f.language) === language);
  const audio = firstPer(
    sounds.map((f): AudioStream => {
      const { codec, name } = codecOf(str(f.acodec), AUDIO, 'other');
      const kbps = num(f.abr) ?? num(f.tbr);
      return { id: str(f.format_id)!, codec, name, kbps: kbps === null ? null : Math.round(kbps), channels: num(f.audio_channels), sizeBytes: sizeOf(f), tags: [] };
    }),
    (a) => (a.kbps === null ? a.id : `${a.name} ${a.kbps} ${a.channels}`),
  );
  audio.forEach((a, i) => {
    if (i === 0) a.tags.push('hq');
    if (a.codec === 'aac' && !isSurround(a)) a.tags.push('compat');
    if (i > 0 && a.kbps !== null && a.kbps <= 96) a.tags.push('small');
  });
  return { video, audio };
}

/** Unknown counts as stereo, like `<=?2` in the video-compat preset. */
export const isSurround = (a: AudioStream) => (a.channels ?? 2) > 2;

/** False when there is nothing to choose, or a music preset would find no audio-only stream. */
export function isPickable(s: StreamSet, kind: 'video' | 'music'): boolean {
  if (s.video.length + s.audio.length < 2) return false;
  return kind === 'video' || s.audio.length > 0;
}

export const findVideo = (s: StreamSet, id: string | null) => s.video.find((v) => v.id === id) ?? null;
export const findAudio = (s: StreamSet, id: string | null) => s.audio.find((a) => a.id === id) ?? null;

export const RECS: readonly Msg[] = [msg('picker.recCompat'), msg('picker.recBest'), msg('picker.recSmall'), msg('picker.recAudio')];
type Recs = [FormatChoice | null, FormatChoice | null, FormatChoice | null, FormatChoice | null];

const MIN_TIER = 480;
const MIN_KBPS = 64;
const smallest = <T extends { sizeBytes: number | null }>(xs: T[]): T | undefined =>
  xs.reduce<T | undefined>((m, x) => (m === undefined || (x.sizeBytes ?? Infinity) < (m.sizeBytes ?? Infinity) ? x : m), undefined);

/** The lowest tier from 480p up, but below the best one; otherwise the next one down. Plain smallest would always be 144p. */
function smallVideo(video: VideoStream[]): VideoStream | undefined {
  const tiers = video.flatMap((v) => (v.tier === null ? [] : [v.tier]));
  const lower = tiers.filter((t) => t < Math.max(...tiers));
  const above = lower.filter((t) => t >= MIN_TIER);
  const tier = above.length > 0 ? Math.min(...above) : Math.max(...(lower.length > 0 ? lower : tiers));
  return smallest(video.filter((v) => v.tier === tier));
}

function smallAudio(audio: AudioStream[]): AudioStream | undefined {
  const above = audio.filter((a) => (a.kbps ?? 0) >= MIN_KBPS);
  return above.length > 0 ? smallest(above) : audio[0];
}

/** In RECS order; null where this link cannot offer it. `base` makes audio only an MP3 for the car preset. */
export function recommend(s: StreamSet, base?: SceneId): Recs {
  const both = (rec: number, v: VideoStream | undefined, a: AudioStream | undefined, container: Container): FormatChoice | null => {
    if (!v || (!a && !v.muxed && s.audio.length > 0)) return null;
    return { video: v.id, audio: v.muxed ? null : (a?.id ?? null), container, audioOut: 'keep', rec, label: RECS[rec] };
  };
  const aacs = s.audio.filter((a) => a.codec === 'aac');
  const aac = aacs.find((a) => !isSurround(a)) ?? aacs[0];
  const best = both(1, s.video[0], s.audio[0], 'mkv');
  const small = both(2, smallVideo(s.video), smallAudio(s.audio), 'mkv');
  return [
    both(0, s.video.find((v) => v.codec === 'avc1' && (v.tier ?? 0) <= 1080), aac, 'mp4'),
    best,
    small && best && small.video === best.video && small.audio === best.audio ? null : small,
    s.audio[0] ? { video: null, audio: s.audio[0].id, container: 'mkv', audioOut: base === 'music-compat' ? 'mp3' : 'keep', rec: 3, label: RECS[3] } : null,
  ];
}

/** Which recommendation the picker opens on, from the preset the link was pasted with. */
export const defaultRec = (base: SceneId): number => (base.startsWith('music') ? 3 : base === 'video-compat' ? 0 : 1);

export function initialChoice(s: StreamSet, base: SceneId): FormatChoice | null {
  const recs = recommend(s, base);
  return recs[defaultRec(base)] ?? recs.find((r) => r !== null) ?? null;
}

/** Only pairs known to merge; a wrong one fails after the whole download (stage4-formats.md). */
export function containerAllowed(v: VideoStream | null, a: AudioStream | null): Record<Container, boolean> {
  const vc = v?.codec;
  const ac = a?.codec;
  return {
    mkv: true,
    mp4: (vc === 'avc1' || vc === 'hevc' || vc === 'vp9' || vc === 'av01') && ac !== 'other',
    webm: (vc === 'vp9' || vc === 'av01') && ac === 'opus',
  };
}

export const coerceContainer = (c: Container, v: VideoStream | null, a: AudioStream | null): Container =>
  containerAllowed(v, a)[c] ? c : 'mkv';

export function comboWarning(c: FormatChoice, v: VideoStream | null, a: AudioStream | null): Msg | null {
  if (!v) {
    if (c.audioOut === 'flac') return msg('picker.warnFlac');
    if (c.audioOut === 'mp3') return msg('picker.warnMp3');
    if (c.audioOut === 'm4a' && a?.codec === 'opus') return msg('picker.warnOpusToAac');
    return null;
  }
  if (a && c.container === 'mp4' && a.codec === 'opus') return msg('picker.warnMp4Opus');
  if (a && c.container === 'mp4' && v.codec !== 'avc1') return msg('picker.warnMp4Codec', { codec: v.name || msg('picker.unknownCodec') });
  if (v.codec === 'av01' && (v.tier ?? 0) >= 2160) return msg('picker.warnAv1');
  return null;
}

/** Measured in stage4-formats.md; a transcode's size follows its own bitrate, not the source's. */
const OUT_KBPS: Record<Exclude<AudioOut, 'keep'>, number> = { m4a: 240, mp3: 230, flac: 1300, opus: 95 };
const transcodes = (out: AudioOut, a: AudioStream) =>
  out !== 'keep' && !(out === 'opus' && a.codec === 'opus') && !(out === 'm4a' && a.codec === 'aac');

export function estimateSize(c: FormatChoice, v: VideoStream | null, a: AudioStream | null, durationSec?: number): number | null {
  if (!v && a && c.audioOut !== 'keep' && transcodes(c.audioOut, a)) {
    return durationSec ? Math.round((OUT_KBPS[c.audioOut] * 1000 * durationSec) / 8) : null;
  }
  const parts = [v, a].filter((x) => x !== null).map((x) => x.sizeBytes);
  if (parts.length === 0 || parts.includes(null)) return null;
  return parts.reduce<number>((n, x) => n + x!, 0);
}

/** Replaces the preset's whole scene segment. The picker's footer shows this same array (ADR-0002). */
export function choiceToSceneArgs(c: FormatChoice): string[] {
  if (c.video !== null) {
    return c.audio === null ? ['-f', c.video] : ['-f', `${c.video}+${c.audio}`, '--merge-output-format', c.container];
  }
  if (c.audio === null) throw new Error('a format choice needs a video or an audio stream');
  const args = ['-f', c.audio, '-x'];
  if (c.audioOut === 'keep') return args;
  args.push('--audio-format', c.audioOut);
  // Best VBR, as the music-compat preset does. FLAC has no quality to set.
  if (c.audioOut !== 'flac') args.push('--audio-quality', '0');
  return args;
}

/** What DLPFMTS will print for this choice: `[]` for a single format. */
export function requestedOf(c: FormatChoice, s: StreamSet): RequestedFormat[] {
  if (c.video === null || c.audio === null) return [];
  return [
    { formatId: c.video, vcodec: findVideo(s, c.video)?.codec ?? null, acodec: 'none', sizeBytes: findVideo(s, c.video)?.sizeBytes ?? null, sizeApprox: true },
    { formatId: c.audio, vcodec: 'none', acodec: findAudio(s, c.audio)?.codec ?? null, sizeBytes: findAudio(s, c.audio)?.sizeBytes ?? null, sizeApprox: true },
  ];
}

/** The built-in preset closest to a pick, for a whole playlist: stream ids differ per video, so the pick itself cannot be used. */
export function presetForChoice(c: FormatChoice): SceneId {
  if (c.video === null) return c.audioOut === 'mp3' ? 'music-compat' : 'music-best';
  return c.container === 'mp4' ? 'video-compat' : 'video-best';
}

export const sameChoice = (a: FormatChoice, b: FormatChoice): boolean =>
  a.video === b.video && a.audio === b.audio && a.container === b.container && a.audioOut === b.audioOut;

export const kindOfChoice = (c: FormatChoice): 'video' | 'music' => (c.video === null ? 'music' : 'video');

/** The extension the finished file gets; null when it depends on the site. */
export function extOfChoice(c: FormatChoice, a: AudioStream | null): string | null {
  if (c.video !== null) return c.audio === null ? null : c.container;
  if (c.audioOut !== 'keep') return c.audioOut;
  return a?.codec === 'opus' ? 'opus' : a?.codec === 'aac' ? 'm4a' : null;
}
