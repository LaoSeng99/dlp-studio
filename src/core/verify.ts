import { type Msg, msg } from '../shared/msg';
import type { Task } from './task';

/** What ffprobe says about a finished file (`-show_entries format=duration,format_name -of json`). */
export interface Probe {
  formatName: string;
  durationSec: number;
}

export type Verdict =
  | { kind: 'ok' }
  | { kind: 'incomplete'; reason: Msg }
  | { kind: 'repair' }
  | { kind: 'broken'; message: Msg };

export const probeArgs = (file: string): string[] => ['-v', 'error', '-show_entries', 'format=duration,format_name', '-of', 'json', file];

export const repairTmp = (file: string): string => `${file}.dlp-repair.tmp`;

const extOf = (file: string) => /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '';

const MUXER: Record<string, string> = { mp4: 'mp4', m4a: 'mp4', m4v: 'mp4', mov: 'mov', mkv: 'matroska', webm: 'webm' };

/** disguised-hls.md #6: remux the raw MPEG-TS; ffmpeg fixes the timestamp jumps on the way. null for a container it cannot target. */
export function repairArgs(file: string): string[] | null {
  const muxer = MUXER[extOf(file)];
  return muxer ? ['-v', 'error', '-y', '-f', 'mpegts', '-i', file, '-c', 'copy', '-f', muxer, repairTmp(file)] : null;
}

export function parseProbe(stdout: string): Probe | null {
  try {
    const f = (JSON.parse(stdout) as { format?: { format_name?: unknown; duration?: unknown } }).format;
    const durationSec = Number(f?.duration);
    if (typeof f?.format_name !== 'string' || !Number.isFinite(durationSec)) return null;
    return { formatName: f.format_name, durationSec };
  } catch {
    return null;
  }
}

/** Skipped fragments, any HLS (disguised segments), and live recordings get checked after the download. */
export function needsVerify(t: Task): boolean {
  if (t.skippedFragments.length > 0 || t.meta.isLive) return true;
  try {
    return /\.m3u8$/i.test(new URL(t.url).pathname);
  } catch {
    return false;
  }
}

/** components.md §5.1 verifying rules. `repaired` means the remux already ran once, so a bad result is final. */
export function judge(p: Probe | null, c: { file: string; expectedSec?: number; skipped: number; repaired: boolean }): Verdict {
  if (!p) return { kind: 'broken', message: msg('verify.unopenable') };
  const tsInside = p.formatName.split(',').includes('mpegts') && extOf(c.file) !== 'ts';
  const expected = c.expectedSec;
  const tooLong = expected !== undefined && expected > 0 && p.durationSec > expected * 1.5;
  if (tsInside || tooLong) {
    if (!c.repaired) return { kind: 'repair' };
    return { kind: 'broken', message: tsInside ? msg('verify.stillTs') : msg('verify.tooLong', { actual: Math.round(p.durationSec), expected: Math.round(expected!) }) };
  }
  const short = expected !== undefined && expected - p.durationSec >= 2 ? Math.round(expected - p.durationSec) : 0;
  if (c.skipped > 0) return { kind: 'incomplete', reason: short ? msg('verify.missingShort', { count: c.skipped, sec: short }) : msg('verify.missing', { count: c.skipped }) };
  if (short) return { kind: 'incomplete', reason: msg('verify.short', { sec: short }) };
  return { kind: 'ok' };
}
