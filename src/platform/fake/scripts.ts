import type { RunEvent } from '../../shared/events';
import { channelName, flatJson, playlistJson, videosOf } from './channel';
import { containerOf, type FileFacts } from './files';
import { DURATION, type FakeFormat, infoJson, LIVE_TITLE, selectFormats, sizeOf, TITLE } from './fixtures';

export interface ScriptLine {
  delay: number;
  ev: RunEvent;
}

const DEFAULT_DIR = 'C:\\Users\\fake\\Downloads';

const valueAfter = (args: string[], flag: string): string | null => {
  const i = args.indexOf(flag);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};

/** Returns the first isolation flag the args lack, or null. Enforces ADR-0003 in tests. */
export function missingIsolation(args: string[]): string | null {
  if (!args.includes('--ignore-config')) return '--ignore-config';
  if (valueAfter(args, '--encoding') !== 'utf-8') return '--encoding utf-8';
  return null;
}

/** The main `-o`; `chapter:` ones are for --split-chapters. */
const templateOf = (args: string[]): string | null => args.find((a, i) => args[i - 1] === '-o' && !a.startsWith('chapter:')) ?? null;

const out = (text: string, delay = 0): ScriptLine => ({ delay, ev: { type: 'line', stream: 'stdout', text } });
const err = (text: string, delay = 0): ScriptLine => ({ delay, ev: { type: 'line', stream: 'stderr', text } });
const exit = (code: number, delay = 0): ScriptLine => ({ delay, ev: { type: 'exit', code, cancelled: false } });

/** URL markers that fail both prefetch and download. Texts follow real yt-dlp output where a spike recorded it. */
const FAILURES: [string, string][] = [
  ['members-only', "ERROR: [generic] fake-id: This video is available to this channel's members only. Use --cookies-from-browser or --cookies for the authentication."],
  ['removed', 'ERROR: [generic] fake-id: This channel does not exist.'],
  ['denied', 'ERROR: [generic] fake-id: Unable to download webpage: HTTP Error 403: Forbidden (caused by <HTTPError 403: Forbidden>)'],
  ['offline', 'ERROR: [generic] fake-id: Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>'],
];
const NO_FORMAT = 'ERROR: [generic] fake-id: Requested format is not available. Use --list-formats for a list of available formats';

const failureOf = (url: string) => FAILURES.find(([m]) => url.includes(m))?.[1] ?? null;

interface Ctx {
  url: string;
  tick: number;
  speed: number;
  base: string;
}

/** Applies a `-o` template the way yt-dlp would for this fake video; `.%(ext)s` is added back by the caller. */
function stemOf(template: string | null, title: string): string {
  if (!template) return title;
  return template
    .replace(/\.%\(ext\)s$/, '')
    .replace(/%\(title\)(\.\d+)?s/g, title)
    .replace(/%\((\w+)\)s/g, '$1')
    .replace(/%%/g, '%');
}

function context(args: string[]): Ctx {
  const url = args[args.length - 1] ?? '';
  const slow = url.includes('slow');
  const dir = (valueAfter(args, '-P') ?? DEFAULT_DIR).replace(/[\\/]+$/, '');
  const title = url.includes('livestream') ? LIVE_TITLE : TITLE;
  return { url, tick: slow ? 1500 : 200, speed: slow ? 48_000 : 4_200_000, base: `${dir}\\${stemOf(templateOf(args), title)}` };
}

/** `--list-extractors` with made-up names (ADR-0004), as in the mock, plus the shapes the real list has. */
export function extractorsScript(): ScriptLine[] {
  const stems = ['arc', 'bel', 'cor', 'dun', 'eon', 'fen', 'gal', 'hux', 'ivo', 'jor', 'kel', 'lum', 'mor', 'nim', 'orb', 'pel', 'qua', 'riv', 'sol', 'tor', 'ulm', 'vex', 'wyn', 'xel', 'yar', 'zor'];
  const kinds = ['cast', 'film', 'play', 'reel', 'media', 'vid', 'tv', 'stream', 'clips', 'radio'];
  const names = new Set(['1film', '24clips', '7reel (CURRENTLY BROKEN)']);
  stems.forEach((m, i) => {
    const base = [m, `${m[0]}ova`, `${m[0]}ent`, `${m[0]}ix`];
    for (let k = 0; k < 4 + ((i * 7) % 5); k++) {
      const name = base[k % 4] + kinds[(i * 3 + k) % 10] + (k % 3 === 2 ? [':playlist', ':user', ':live'][i % 3] : '');
      names.add(i % 6 === 1 && k === 0 ? `${name} (CURRENTLY BROKEN)` : name);
    }
  });
  return [...[...names].sort().map((n) => out(n)), exit(0, 300)];
}

/** Fake ffprobe: reports the facts the fake download or remux recorded for the path. */
export function probeScript(args: string[], facts: Map<string, FileFacts>): ScriptLine[] {
  const path = args[args.length - 1];
  const f = facts.get(path);
  if (!f) return [err(`${path}: Invalid data found when processing input`, 50), exit(1)];
  return [out(JSON.stringify({ format: { format_name: f.formatName, duration: f.durationSec.toFixed(6) } }), 50), exit(0)];
}

/** Fake ffmpeg remux (`-f mpegts -i <in> -c copy -f <muxer> <out>`): fixes the timestamps unless marked unfixable. */
export function remuxScript(args: string[], facts: Map<string, FileFacts>): ScriptLine[] {
  const input = valueAfter(args, '-i');
  const f = input ? facts.get(input) : undefined;
  if (!input || !f) return [err(`${input}: No such file or directory`, 50), exit(1)];
  const muxer = args[args.lastIndexOf('-f') + 1];
  const fixed: FileFacts = f.unfixable ? f : { formatName: muxer === 'matroska' ? containerOf('mkv') : containerOf(muxer), durationSec: Math.min(f.durationSec, DURATION) };
  facts.set(args[args.length - 1], fixed);
  return [exit(0, 100)];
}

/** `healed`: the gap of a `fragment-gap` URL is gone, as after the user refilled a `heal` link. */
export function script(args: string[], o: { healed?: boolean } = {}): ScriptLine[] {
  if (args.includes('--flat-playlist') && !args.includes('--no-playlist')) return flatScript(args);
  return args.includes('-J') ? prefetchScript(args) : downloadScript(args, !!o.healed);
}

/** URL markers for one link with four videos: `album` lists their pages, `multi-post` holds them itself (stage7-errors.md). */
const groupOf = (url: string) => (url.includes('album') ? { title: 'CC Mixtape', pages: true } : url.includes('multi-post') ? { title: 'Four clips', pages: false } : null);

function groupScript(c: Ctx, args: string[], head: ScriptLine, group: { title: string; pages: boolean }): ScriptLine[] {
  const videos = videosOf(c.url);
  const dir = (valueAfter(args, '-P') ?? DEFAULT_DIR).replace(/[\\/]+$/, '');
  const ext = args.includes('-x') ? (valueAfter(args, '--audio-format') ?? 'opus') : (valueAfter(args, '--merge-output-format') ?? 'mkv');
  const items = videos.flatMap((v, i) => {
    const file = `${dir}\\${v.title}.${ext}`;
    const info = { ...infoJson(v.url, null, false), id: v.id, title: v.title, webpage_url: v.url };
    return [
      out(`[download] Downloading item ${i + 1} of ${videos.length}`),
      ...(group.pages ? [out(`[generic] Extracting URL: ${v.url}`)] : []),
      ...infoLines(info, [], c.tick),
      ...stream(c, '251', file, 8 * 1024 * 1024),
      ...postprocess('MoveFiles', '', c.tick),
      out(`DLPFILE|${file}`),
    ];
  });
  return [
    head,
    out(`[download] Downloading playlist: ${group.title}`, c.tick),
    out(`[generic] Playlist ${group.title}: Downloading ${videos.length} items of ${videos.length}`),
    ...items,
    out(`[download] Finished downloading playlist: ${group.title}`),
    exit(0),
  ];
}

/** `-J --no-playlist`: one JSON line on stdout. `meta-fail` fails here only, like an extraction 503 (stage3-io.md #6). */
function prefetchScript(args: string[]): ScriptLine[] {
  const { url, tick } = context(args);
  const fail = failureOf(url) ?? (url.includes('meta-fail') ? 'ERROR: [generic] clip: Unable to download webpage: HTTP Error 503' : null);
  if (fail) return [err(fail, tick), exit(1)];
  const group = groupOf(url);
  if (group) {
    const entries = videosOf(url).slice(0, 2).map((v) => (group.pages ? { _type: 'url', url: v.url, title: v.title } : { id: v.id, title: v.title, formats: [] }));
    return [out(JSON.stringify({ _type: 'playlist', title: group.title, playlist_count: 4, webpage_url: url, entries }), tick), exit(0)];
  }
  const info = infoJson(url, valueAfter(args, '-f'), url.includes('livestream'));
  if (!info) return [err(NO_FORMAT, tick), exit(1)];
  return [out(JSON.stringify(info), tick), exit(0)];
}

/** A channel that cannot be read prints `null` and fails (stage5-lists.md L5). */
function flatScript(args: string[]): ScriptLine[] {
  const { url, tick } = context(args);
  const fail = failureOf(url);
  if (fail) return [err(fail, tick * 4), out('null'), exit(1)];
  if (valueAfter(args, '--playlist-items') === '0') return [out(JSON.stringify(playlistJson(url)), tick * 4), exit(0)];
  return [out(JSON.stringify(flatJson(url)), tick * 6), exit(0)];
}

const META_KEYS = ['webpage_url', 'id', 'title', 'duration', 'filesize', 'filesize_approx', 'uploader', 'thumbnail', 'extractor_key', 'is_live', 'format_id', 'vcodec', 'acodec'];
const FMT_KEYS = ['format_id', 'vcodec', 'acodec', 'filesize', 'filesize_approx'];

function pickKeys(o: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null).map((k) => [k, o[k]]));
}

function infoLines(info: Record<string, unknown>, requested: FakeFormat[], tick: number): ScriptLine[] {
  return [
    out(`[info] fake-id: Downloading 1 format(s): ${String(info.format_id)}`, tick),
    out(`DLPMETA|${JSON.stringify(pickKeys(info, META_KEYS))}`),
    out(`DLPFMTS|${JSON.stringify(requested.map((f) => pickKeys(f as unknown as Record<string, unknown>, FMT_KEYS)))}`),
  ];
}

function progressLine(formatId: string, filename: string, total: number, step: number, speed: number, status = 'downloading') {
  const downloaded = Math.round((total * step) / 10);
  const p = { status, downloaded_bytes: downloaded, total_bytes: total, speed, eta: Math.round((total - downloaded) / speed), _percent: step * 10, filename };
  return `DLP|${formatId}|${JSON.stringify(p)}`;
}

function stream(c: Ctx, formatId: string, filename: string, total: number, from = 0, to = 10): ScriptLine[] {
  const lines = from === 0 ? [out(`[download] Destination: ${filename}`, c.tick)] : [];
  for (let step = from; step <= to; step++) lines.push(out(progressLine(formatId, filename, total, step, c.speed), c.tick));
  return lines;
}

function postprocess(name: string, note: string, tick: number): ScriptLine[] {
  return [
    out(`DLPPP|${JSON.stringify({ status: 'started', postprocessor: name })}`, tick),
    ...(note ? [out(note)] : []),
    out(`DLPPP|${JSON.stringify({ status: 'finished', postprocessor: name })}`, tick * 2),
  ];
}

const fragmentRetries = (code: string, fragment: number, attempts: number, max = 10): ScriptLine[] =>
  Array.from({ length: attempts }, (_, i) => [
    out(`[download] Got error: ${code}. Retrying fragment ${fragment} (${i + 1}/${max})...`),
    out(`Sleeping ${(2 ** i).toFixed(2)} seconds ...`),
  ]).flat();

/** The first stream's lines, with the `retry` / `fragment-gap` markers applied at fragment 4. */
function firstStream(c: Ctx, args: string[], formatId: string, filename: string, total: number, healed: boolean): { lines: ScriptLine[]; aborted: boolean } {
  if (c.url.includes('fragment-gap') && !healed) {
    const max = Number(valueAfter(args, '--fragment-retries') ?? 10);
    const head = [out('[hlsnative] Total fragments: 10'), ...stream(c, formatId, filename, total, 0, 3), ...fragmentRetries('HTTP Error 404: Not Found', 4, max, max)];
    if (args.includes('--abort-on-unavailable-fragments')) {
      const tail = [
        err('ERROR: '),
        err(`[download] Got error: HTTP Error 404: Not Found. Giving up after ${max} retries`),
        err('ERROR: fragment 4 not found, unable to continue'),
      ];
      return { lines: [...head, ...tail], aborted: true };
    }
    return { lines: [...head, out('[download] fragment not found; Skipping fragment 4 ...'), ...stream(c, formatId, filename, total, 4)], aborted: false };
  }
  if (c.url.includes('retry')) {
    const lines = [...stream(c, formatId, filename, total, 0, 3), ...fragmentRetries('HTTP Error 503: Service Unavailable', 4, 2, Number(valueAfter(args, '--fragment-retries') ?? 10)), ...stream(c, formatId, filename, total, 4)];
    return { lines, aborted: false };
  }
  return { lines: stream(c, formatId, filename, total), aborted: false };
}

/** Output shaped like yt-dlp with IO_ARGS. See FAILURES and firstStream for the URL markers; `slow` stretches timing. */
export function downloadScript(args: string[], healed = false): ScriptLine[] {
  const c = context(args);
  const head = out(`[generic] Extracting URL: ${c.url}`);
  const fail = failureOf(c.url);
  if (fail) return [head, err(fail, c.tick), exit(1)];
  if (c.url.includes('livestream')) return liveScript(c, head);
  // The site's home page: a feed that is empty without an account.
  if (c.url.includes('empty-feed')) return [head, out('[download] Downloading playlist: recommended', c.tick), exit(0)];

  const group = groupOf(c.url);
  if (group) return groupScript(c, args, head, group);

  const spec = valueAfter(args, '-f');
  const pick = selectFormats(spec, c.url);
  const info = infoJson(c.url, spec, false);
  if (!pick || !info) return [head, err(NO_FORMAT, c.tick), exit(1)];

  const extract = args.includes('-x');
  const merged = pick.requested.length > 0;
  const ext = extract
    ? (valueAfter(args, '--audio-format') ?? (String(info.acodec).startsWith('mp4a') ? 'm4a' : 'opus'))
    : (valueAfter(args, '--recode-video') ?? valueAfter(args, '--merge-output-format') ?? 'mkv');
  const file = `${c.base}.${ext}`;
  const lines: ScriptLine[] = [head, ...infoLines(info, pick.requested, c.tick)];

  if (c.url.includes('exists')) {
    const total = merged ? pick.requested.reduce((n, f) => n + sizeOf(f), 0) : Number(info.filesize ?? 0);
    lines.push(
      out(`[download] ${file} has already been downloaded`),
      out(progressLine(String(info.format_id), file, total, 10, c.speed, 'finished')),
      ...postprocess('MoveFiles', '', c.tick),
      out(`DLPFILE|${file}`),
      exit(0),
    );
    return lines;
  }

  const parts = merged
    ? pick.requested.map((f) => ({ id: f.format_id, name: `${c.base}.f${f.format_id}.${f.ext}`, total: sizeOf(f) }))
    : [{ id: pick.formatId, name: `${c.base}.${String(info.ext)}`, total: Number(info.filesize ?? 0) || 8 * 1024 * 1024 }];
  const first = firstStream(c, args, parts[0].id, parts[0].name, parts[0].total, healed);
  lines.push(...first.lines);
  if (first.aborted) return [...lines, exit(1)];
  for (const p of parts.slice(1)) lines.push(...stream(c, p.id, p.name, p.total));

  if (extract) lines.push(...postprocess('ExtractAudio', `[ExtractAudio] Destination: ${file}`, c.tick));
  else if (merged) lines.push(...postprocess('Merger', `[Merger] Merging formats into "${file}"`, c.tick));
  const recode = valueAfter(args, '--recode-video');
  if (recode) lines.push(...postprocess('VideoConvertor', `[VideoConvertor] Converting video; Destination: ${file}`, c.tick));
  lines.push(...postprocess('MoveFiles', '', c.tick), out(`DLPFILE|${file}`, c.tick), exit(0));
  return lines;
}

/** A list sync (`-i`): every video of the fake channel in turn, as in stage5-lists.md S2 to S11. */
export function listScript(args: string[], o: { archived: string[]; onDisk(path: string): boolean }): ScriptLine[] {
  const c = context(args);
  const fail = failureOf(c.url);
  if (fail) return [err(fail, c.tick), exit(1)];
  const videos = videosOf(c.url);
  const dir = (valueAfter(args, '-P') ?? DEFAULT_DIR).replace(/[\\/]+$/, '');
  const ext = args.includes('-x') ? (valueAfter(args, '--audio-format') ?? 'opus') : (valueAfter(args, '--merge-output-format') ?? 'mkv');
  const uploader = channelName(c.url);
  const lines: ScriptLine[] = [out(`[download] Downloading playlist: ${uploader}`, c.tick)];
  // Seen before in this run too: yt-dlp notices a file it has just written.
  const written = new Set<string>();
  videos.forEach((v, i) => {
    lines.push(out(`[download] Downloading item ${i + 1} of ${videos.length}`, c.tick));
    if (o.archived.includes(`fakesite ${v.id}`)) return lines.push(out(`[download] ${v.id}: ${v.title} has already been recorded in the archive`));
    if (v.live) return lines.push(out(`[download] ${v.title} does not pass filter (${valueAfter(args, '--match-filters')}), skipping ..`));
    if (v.fails) return lines.push(err(`ERROR: [FakeSite] ${v.id}: Unable to download webpage: HTTP Error 404: Not Found`, c.tick));
    const stem = (valueAfter(args, '-o') ?? '').replace(/%\(uploader\)s/g, uploader).replace(/%\(title\)(\.\d+)?s/g, v.title).replace(/%\(id\)s/g, v.id);
    const file = `${dir}\\${stem.replace(/%\(ext\)s$/, ext).replace(/\//g, '\\')}`;
    const info = { id: v.id, title: v.title, duration: DURATION, uploader, extractor_key: 'FakeSite', webpage_url: v.url, thumbnail: infoJson(v.url, null, false)?.thumbnail, is_live: false, filesize_approx: 8 * 1024 * 1024 };
    lines.push(out(`DLPMETA|${JSON.stringify(info)}`, c.tick));
    if (o.onDisk(file) || written.has(file)) lines.push(out(`[download] ${file} has already been downloaded`));
    else lines.push(...stream(c, '251', file, 8 * 1024 * 1024), ...postprocess('MoveFiles', '', c.tick));
    written.add(file);
    return lines.push(out(`DLPFILE|${file}`));
  });
  lines.push(out(`[download] Finished downloading playlist: ${uploader}`), exit(videos.some((v) => v.fails) ? 1 : 0));
  return lines;
}

/** What yt-dlp prints after Ctrl+C on a live recording (stage3-io.md live D): ffmpeg stops, then the usual finish. */
export function liveStopTail(args: string[]): ScriptLine[] {
  const c = context(args);
  const file = `${c.base}.mp4`;
  return [
    err('[ffmpeg] Interrupted by user', 50),
    ...postprocess('FixupM3u8', `[FixupM3u8] Fixing MPEG-TS in MP4 container of "${file}"`, c.tick),
    ...postprocess('MoveFiles', '', c.tick),
    out(`DLPFILE|${file}`),
    exit(0),
  ];
}

/** How many seconds the fake live stream records before it ends by itself. */
export const liveSeconds = (args: string[]): number => (args[args.length - 1]?.includes('slow') ? 600 : 20);

const hms = (sec: number) => [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, '0')).join(':');

/** Live: no DLP| lines while recording, only ffmpeg stats on stderr (stage3-io.md live B). The fake stream ends by itself. */
function liveScript(c: Ctx, head: ScriptLine): ScriptLine[] {
  const info = infoJson(c.url, null, true)!;
  const file = `${c.base}.mp4`;
  const count = liveSeconds([c.url]);
  const lines: ScriptLine[] = [head, ...infoLines(info, [], c.tick), out(`[download] Destination: ${file}`)];
  for (let i = 1; i <= count; i++) {
    const kib = i * 256;
    lines.push(err(`frame=${String(i * 25).padStart(6)} fps= 25 q=-1.0 size=${String(kib).padStart(8)}KiB time=${hms(i)}.00 bitrate= 466.0kbits/s speed=   1x`, 1000));
  }
  lines.push(
    out(progressLine('hls-live', file, count * 256 * 1024, 10, 60_000, 'finished')),
    ...postprocess('FixupM3u8', `[FixupM3u8] Fixing MPEG-TS in MP4 container of "${file}"`, c.tick),
    ...postprocess('MoveFiles', '', c.tick),
    out(`DLPFILE|${file}`),
    exit(0),
  );
  return lines;
}
