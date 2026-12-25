import { choiceToSceneArgs } from '../formats';
import { headerArgs } from '../headers';
import { LIST_TEMPLATE, SCENES } from './presets';
import type { Job, Paths, Preset, PresetOptions, Segment } from './types';

const winJoin = (dir: string, name: string) => `${dir.replace(/[\\/]+$/, '')}\\${name}`;

/** Rust's prepare_temp and remove_temp accept only this shape (files.rs `check_temp`). */
export function tempDirOf(outputDir: string, key: string): string {
  if (!/^[0-9a-f]{8}$/.test(key)) throw new Error(`invalid temp key: ${key}`);
  return winJoin(outputDir, `.dlp-studio\\${key}`);
}

export function isolationArgs(paths: Paths): string[] {
  return [
    '--ignore-config',
    '--no-plugin-dirs',
    '--ffmpeg-location', winJoin(paths.bin, 'ffmpeg'),
    '--no-js-runtimes',
    '--js-runtimes', `deno:${winJoin(paths.bin, 'deno\\deno.exe')}`,
    '--cache-dir', paths.cache,
    '--encoding', 'utf-8',
  ];
}

/** Verified in docs/spikes/stage3-io.md. `--no-quiet` must follow `--print`, which implies `--quiet`. */
export const IO_ARGS: readonly string[] = [
  '--progress',
  '--newline',
  '--progress-template', 'download:DLP|%(info.format_id)s|%(progress)j',
  '--progress-template', 'postprocess:DLPPP|%(progress)j',
  '--print', 'video:DLPMETA|%(.{id,title,duration,filesize,filesize_approx,uploader,thumbnail,extractor_key,webpage_url,is_live,format_id,vcodec,acodec})j',
  '--print', 'video:DLPFMTS|%(requested_formats.:.{format_id,vcodec,acodec,filesize,filesize_approx})j',
  '--print', 'after_move:DLPFILE|%(filepath)s',
  '--no-quiet',
  '--retry-sleep', 'http:exp=1:8',
  '--retry-sleep', 'fragment:exp=1:4',
];

// Single: 3 tries (~7 s each); a missed fragment can be refilled later. In a list it fails the video, so it tries 10.
const fragmentRetries = (refillable: boolean) => ['--fragment-retries', refillable ? '3' : '10'];

/** A live stream would hold a download slot until it ends; its replay is picked up by a later sync (stage5-lists.md S11). */
const SKIP_LIVE = ['--match-filters', '!is_live & live_status!=?is_upcoming'];

export const RATE_RE = /^\d+(\.\d+)?[KMG]?$/;

function assertUrl(url: string) {
  if (!/^https?:\/\//i.test(url)) throw new Error(`invalid url: ${url}`);
}

function trim(template: string, on: boolean) {
  return on ? template.replace(/%\(title\)s/g, '%(title).200s') : template;
}

/** `-<hash>` goes before the extension, so a custom preset template keeps its folders and fields. */
function outputTemplate(o: PresetOptions, output: { name: string } | { hash: string } | undefined): string {
  if (output && 'name' in output) {
    if (!output.name || /[\\/]/.test(output.name)) throw new Error(`invalid output name: ${output.name}`);
    return `${output.name.replace(/%/g, '%%')}.%(ext)s`;
  }
  const t = trim(o.outputTemplate, o.trimTitle);
  if (!output) return t;
  if (!/^[0-9a-f]{8}$/.test(output.hash)) throw new Error(`invalid output hash: ${output.hash}`);
  return t.endsWith('.%(ext)s') ? `${t.slice(0, -'.%(ext)s'.length)}-${output.hash}.%(ext)s` : `${t}-${output.hash}`;
}

/** Keeps containers that can hold a cover and turns any other into MKV; without it the download fails (stage6-presets.md C2). */
const COVER_REMUX = ['--remux-video', 'mp4>mp4/mkv>mkv/m4a>m4a/mov>mov/mkv'];

/** Chapter files ignore the main -o, so they would miss its folder (stage6-presets.md K2). */
const chapterTemplate = (main: string) => `chapter:${main.slice(0, main.lastIndexOf('/') + 1)}%(title).100s - %(section_number)03d %(section_title).80s [%(id)s].%(ext)s`;

function optionArgs(o: PresetOptions, c: { scene: string[]; template: string; live: boolean; singleConn: boolean; list: boolean }): string[] {
  const { scene, live, singleConn } = c;
  const audio = scene.includes('-x');
  const a: string[] = [];
  if (o.embedMetadata) a.push('--embed-metadata');
  // WebM holds no cover; a user who picked it keeps it.
  if (o.embedThumbnail && scene[scene.indexOf('--merge-output-format') + 1] !== 'webm') {
    a.push('--embed-thumbnail', ...(audio || scene.includes('--recode-video') ? [] : COVER_REMUX));
  }
  if (o.embedChapters) a.push('--embed-chapters');
  // On audio they cannot be embedded and would be left beside it as files (S5).
  if (o.embedSubs && !audio) {
    a.push('--embed-subs');
    if (o.subLangs) a.push('--sub-langs', o.subLangs);
    // Alone, --write-auto-subs replaces the human-made ones; --write-subs would then keep the files (S1, S2).
    if (o.autoSubs) a.push('--write-subs', '--write-auto-subs', '--compat-options', 'no-keep-subs');
    // Or one subtitle that cannot be fetched fails the video (S3). A list has it already.
    if (!c.list) a.push('-i');
  }
  if (o.sponsorblockRemove) a.push('--sponsorblock-remove', o.sponsorblockRemove, '--force-keyframes-at-cuts');
  if (o.splitChapters) a.push('--split-chapters', '-o', chapterTemplate(c.template));
  const n = o.concurrentFragments;
  if (!Number.isInteger(n) || n < 1 || n > 16) throw new Error(`invalid concurrentFragments: ${n}`);
  if (n > 1 && !singleConn) a.push('-N', String(n));
  if (o.limitRate) {
    if (!RATE_RE.test(o.limitRate)) throw new Error(`invalid limitRate: ${o.limitRate}`);
    a.push('--limit-rate', o.limitRate);
  }
  if (o.impersonate) a.push('--impersonate', o.impersonate);
  if (o.hlsUseMpegts && live) a.push('--hls-use-mpegts');
  return a;
}

export function buildArgs(job: Job, preset: Preset, paths: Paths): Segment[] {
  assertUrl(job.url);
  const iso: Segment = { tag: 'iso', args: isolationArgs(paths) };
  const url: Segment = { tag: 'url', args: [job.url] };

  if (job.kind === 'prefetch') {
    // Changes nothing for a single video; an album answers with two entries instead of opening every page (stage7-errors.md).
    const mode: Segment = { tag: 'mode', args: ['-J', '--no-playlist', '--flat-playlist', '--playlist-items', '1:2'] };
    const f = job.anyFormat ? -1 : SCENES[preset.base].args.indexOf('-f');
    if (f < 0) return [iso, mode, url];
    return [iso, { tag: 'scene', args: SCENES[preset.base].args.slice(f, f + 2) }, mode, url];
  }

  if (job.kind === 'playlist-info') return [iso, { tag: 'mode', args: ['-J', '--flat-playlist', '--playlist-items', '0'] }, url];
  if (job.kind === 'list-check') return [iso, { tag: 'mode', args: ['-J', '--flat-playlist'] }, url];

  const o = preset.opts;
  const scene = job.kind === 'single' && job.choice ? choiceToSceneArgs(job.choice) : [...SCENES[preset.base].args];
  const dirs = [
    '-P', paths.outputDir,
    // .part, .ytdl, kept fragments and unmerged streams stay here until the final file moves out (spike in stage3-io.md "-P temp").
    ...(job.temp ? ['-P', `temp:${tempDirOf(paths.outputDir, job.temp)}`] : []),
  ];
  const template = job.kind === 'single' ? outputTemplate(o, job.output) : trim(LIST_TEMPLATE, o.trimTitle);
  const mode =
    job.kind === 'single'
      ? [
          ...dirs,
          '-o', template,
          '--no-playlist',
          // Without it a missing fragment is skipped and the exit code is still 0 (retry-fragments.md).
          // Kept fragments let a later run fetch only the skipped ones (archive-and-gaps.md).
          ...(job.skipMissing ? (job.live ? [] : ['--keep-fragments']) : ['--abort-on-unavailable-fragments']),
          ...fragmentRetries(true),
          ...(job.forceOverwrites ? ['--force-overwrites'] : []),
        ]
      : [
          ...dirs,
          '-o', template,
          '-i',
          // Skipping instead would archive a file with gaps, and no later sync would fix it (S9, S10).
          '--abort-on-unavailable-fragments',
          ...fragmentRetries(false),
          ...SKIP_LIVE,
          ...(job.redownload ? [] : ['--download-archive', winJoin(paths.archivesDir, `${job.listId}.txt`)]),
        ];

  return [
    iso,
    { tag: 'io', args: [...IO_ARGS] },
    { tag: 'scene', args: scene },
    {
      tag: 'opts',
      args: [
        ...optionArgs(o, { scene, template, live: job.kind === 'single' && !!job.live, singleConn: job.kind === 'single' && !!job.singleConn, list: job.kind === 'list' }),
        ...(job.kind === 'single' ? headerArgs(job.headers ?? []) : []),
      ],
    },
    { tag: 'mode', args: mode },
    url,
  ];
}

export const flatten = (segments: Segment[]): string[] => segments.flatMap((s) => s.args);
