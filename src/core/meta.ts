import { type StreamSet, streamsFromFormats } from './formats';
import { isObj, metaFromObject, requestedFromValue, type RequestedFormat } from './runner/parse';
import { metaFromDownload, type MetaFields } from './task';

export interface PrefetchInfo {
  meta: MetaFields;
  /** `[]` when one single-file format was picked, as DLPFMTS prints it. null if `-J` said nothing about formats. */
  requested: RequestedFormat[] | null;
  /** What the format picker offers. */
  streams: StreamSet;
}

export function parseInfo(stdout: string): unknown {
  for (const text of [stdout, ...stdout.split(/\r?\n/)]) {
    const s = text.trim();
    if (!s.startsWith('{')) continue;
    try {
      return JSON.parse(s);
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}

/** Reads `-J --no-playlist` stdout. null for anything that is not a single video's info dict. */
export function fromJson(stdout: string): PrefetchInfo | null {
  const v = parseInfo(stdout);
  if (!isObj(v) || (v._type !== undefined && v._type !== 'video')) return null;
  const meta = metaFromDownload(metaFromObject(v));
  if (meta.title === undefined && meta.videoId === undefined) return null;

  let requested = requestedFromValue(v.requested_formats);
  if (requested === null && typeof v.format_id === 'string') requested = [];
  if (meta.sizeBytes === undefined && requested && requested.length > 0 && requested.every((f) => f.sizeBytes !== null)) {
    meta.sizeBytes = requested.reduce((n, f) => n + (f.sizeBytes ?? 0), 0);
    meta.sizeApprox = requested.some((f) => f.sizeApprox);
  }
  return { meta, requested, streams: streamsFromFormats(v.formats, meta.durationSec) };
}
