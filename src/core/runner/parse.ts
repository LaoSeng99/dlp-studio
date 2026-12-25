export interface Progress {
  kind: 'progress';
  /** Which requested format this stream is; match it against `formats` to tell video from audio. */
  formatId: string | null;
  status: string;
  downloadedBytes: number | null;
  totalBytes: number | null;
  /** Fragmented downloads only report an estimate. */
  totalApprox: boolean;
  speed: number | null;
  eta: number | null;
  percent: number | null;
  filename: string | null;
}

export interface DownloadMeta {
  id: string | null;
  title: string | null;
  durationSec: number | null;
  sizeBytes: number | null;
  sizeApprox: boolean;
  uploader: string | null;
  thumbnail: string | null;
  extractor: string | null;
  webpageUrl: string | null;
  isLive: boolean;
  formatId: string | null;
  vcodec: string | null;
  acodec: string | null;
}

export interface RequestedFormat {
  formatId: string;
  vcodec: string | null;
  acodec: string | null;
  sizeBytes: number | null;
  sizeApprox: boolean;
}

export type ParsedLine =
  | Progress
  | { kind: 'postprocess'; status: string; postprocessor: string }
  | { kind: 'file'; path: string }
  | { kind: 'meta'; meta: DownloadMeta }
  | { kind: 'formats'; formats: RequestedFormat[] }
  | { kind: 'retry'; reason: string; fragment: number | null; attempt: number; max: number }
  | { kind: 'fragment-skip'; index: number }
  | { kind: 'fragment-total'; count: number }
  | { kind: 'already-downloaded'; path: string }
  /** Playlists only (stage5-lists.md S2, S3, S11): the next entry begins; it is in the archive; --match-filters skipped it. */
  | { kind: 'item'; index: number; count: number }
  | { kind: 'archived' }
  | { kind: 'filtered' }
  | { kind: 'ffmpeg-progress'; sizeBytes: number | null; timeSec: number | null }
  | { kind: 'log'; text: string };

type Obj = Record<string, unknown>;

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

function json(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}
export const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const obj = (body: string): Obj | null => {
  const v = json(body);
  return isObj(v) ? v : null;
};

function size(o: Obj) {
  const exact = num(o.filesize);
  const approx = num(o.filesize_approx);
  return { sizeBytes: exact ?? approx, sizeApprox: exact === null && approx !== null };
}

function progress(rest: string): Progress | null {
  const bar = rest.indexOf('|');
  if (bar < 0) return null;
  const id = rest.slice(0, bar);
  const o = obj(rest.slice(bar + 1));
  const status = str(o?.status);
  if (!o || !status) return null;
  const exact = num(o.total_bytes);
  const estimate = num(o.total_bytes_estimate);
  return {
    kind: 'progress',
    formatId: id && id !== 'NA' ? id : null,
    status,
    downloadedBytes: num(o.downloaded_bytes),
    totalBytes: exact ?? estimate,
    totalApprox: exact === null && estimate !== null,
    speed: num(o.speed),
    eta: num(o.eta),
    percent: num(o._percent),
    filename: str(o.filename),
  };
}

/** Also reads a `-J` info dict, which has the same top-level keys. */
export function metaFromObject(o: Obj): DownloadMeta {
  return {
    id: str(o.id),
    title: str(o.title),
    durationSec: num(o.duration),
    ...size(o),
    uploader: str(o.uploader),
    thumbnail: str(o.thumbnail),
    extractor: str(o.extractor_key),
    webpageUrl: str(o.webpage_url),
    isLive: o.is_live === true,
    formatId: str(o.format_id),
    vcodec: str(o.vcodec),
    acodec: str(o.acodec),
  };
}

export function requestedFromValue(v: unknown): RequestedFormat[] | null {
  if (!Array.isArray(v)) return null;
  const out: RequestedFormat[] = [];
  for (const f of v) {
    const formatId = isObj(f) ? str(f.format_id) : null;
    if (!isObj(f) || !formatId) return null;
    out.push({ formatId, vcodec: str(f.vcodec), acodec: str(f.acodec), ...size(f) });
  }
  return out;
}

const UNIT: Record<string, number> = { B: 1, kB: 1024, KiB: 1024, MB: 1024 ** 2, MiB: 1024 ** 2, GB: 1024 ** 3, GiB: 1024 ** 3 };

function ffmpegProgress(line: string): ParsedLine | null {
  if (!/^(frame|size)=/.test(line) || !line.includes('time=')) return null;
  const s = /\bL?size=\s*([\d.]+)\s*(B|kB|KiB|MB|MiB|GB|GiB)\b/.exec(line);
  const t = /\btime=(\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(line);
  return {
    kind: 'ffmpeg-progress',
    sizeBytes: s ? Math.round(Number(s[1]) * UNIT[s[2]]) : null,
    timeSec: t ? Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]) : null,
  };
}

const RETRY_RE = /^\[[\w:]+\] Got error: (.*?)\.? Retrying(?: fragment (\d+))? \((\d+)\/(\d+)\)\.\.\.$/;
const SKIP_RE = /^\[download\] .*Skipping fragment (\d+) \.\.\.$/;
const TOTAL_RE = /^\[(?:hlsnative|dashsegments)\] Total fragments: (\d+)$/;
const ITEM_RE = /^\[download\] Downloading item (\d+) of (\d+)$/;
const ARCHIVED_RE = /^\[download\] .*has already been recorded in the archive$/;
const FILTERED_RE = /^\[download\] .* does not pass filter \(.*\), skipping \.\.$/;
const ALREADY_RE = /^\[download\] (.+) has already been downloaded$/;

function prefixed(line: string, prefix: string): string | null {
  return line.startsWith(prefix) ? line.slice(prefix.length) : null;
}

export function parseLine(line: string): ParsedLine {
  const log = { kind: 'log', text: line } as const;
  let rest: string | null;

  if ((rest = prefixed(line, 'DLPFILE|')) !== null) return rest ? { kind: 'file', path: rest } : log;
  if ((rest = prefixed(line, 'DLPPP|')) !== null) {
    const o = obj(rest);
    const status = str(o?.status);
    const postprocessor = str(o?.postprocessor);
    return status && postprocessor ? { kind: 'postprocess', status, postprocessor } : log;
  }
  if ((rest = prefixed(line, 'DLPMETA|')) !== null) {
    const o = obj(rest);
    return o ? { kind: 'meta', meta: metaFromObject(o) } : log;
  }
  if ((rest = prefixed(line, 'DLPFMTS|')) !== null) {
    const f = requestedFromValue(json(rest));
    return f ? { kind: 'formats', formats: f } : log;
  }
  if ((rest = prefixed(line, 'DLP|')) !== null) return progress(rest) ?? log;

  let m: RegExpExecArray | null;
  if ((m = RETRY_RE.exec(line))) {
    return { kind: 'retry', reason: m[1], fragment: m[2] ? Number(m[2]) : null, attempt: Number(m[3]), max: Number(m[4]) };
  }
  if ((m = SKIP_RE.exec(line))) return { kind: 'fragment-skip', index: Number(m[1]) };
  if ((m = TOTAL_RE.exec(line))) return { kind: 'fragment-total', count: Number(m[1]) };
  if ((m = ALREADY_RE.exec(line))) return { kind: 'already-downloaded', path: m[1] };
  if ((m = ITEM_RE.exec(line))) return { kind: 'item', index: Number(m[1]), count: Number(m[2]) };
  if (ARCHIVED_RE.test(line)) return { kind: 'archived' };
  if (FILTERED_RE.test(line)) return { kind: 'filtered' };
  return ffmpegProgress(line) ?? log;
}
