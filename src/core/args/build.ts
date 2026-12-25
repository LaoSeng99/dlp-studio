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

const RATE_RE = /^\d+(\.\d+)?[KMG]?$/;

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

function optionArgs(o: PresetOptions, live: boolean, singleConn: boolean): string[] {
  const a: string[] = [];
  if (o.embedMetadata) a.push('--embed-metadata');
  if (o.embedThumbnail) a.push('--embed-thumbnail');
  if (o.embedChapters) a.push('--embed-chapters');
  if (o.embedSubs) {
    a.push('--embed-subs');
    if (o.subLangs) a.push('--sub-langs', o.subLangs);
    if (o.autoSubs) a.push('--write-auto-subs');
  }
  if (o.sponsorblockRemove) a.push('--sponsorblock-remove', o.sponsorblockRemove, '--force-keyframes-at-cuts');
  if (o.splitChapters) a.push('--split-chapters');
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
    const mode: Segment = { tag: 'mode', args: ['-J', '--no-playlist'] };
    const f = job.anyFormat ? -1 : SCENES[preset.base].args.indexOf('-f');
    if (f < 0) return [iso, mode, url];
    return [iso, { tag: 'scene', args: SCENES[preset.base].args.slice(f, f + 2) }, mode, url];
  }

  if (job.kind === 'list-check') return [iso, { tag: 'mode', args: ['-J', '--flat-playlist'] }, url];

  const o = preset.opts;
  const scene = job.kind === 'single' && job.choice ? choiceToSceneArgs(job.choice) : [...SCENES[preset.base].args];
  const dirs = [
    '-P', paths.outputDir,
    // .part, .ytdl, kept fragments and unmerged streams stay here until the final file moves out (spike in stage3-io.md "-P temp").
    ...(job.temp ? ['-P', `temp:${tempDirOf(paths.outputDir, job.temp)}`] : []),
  ];
  const mode =
    job.kind === 'single'
      ? [
          ...dirs,
          '-o', outputTemplate(o, job.output),
          '--no-playlist',
          // Without it a missing fragment is skipped and the exit code is still 0 (retry-fragments.md).
          // Kept fragments let a later run fetch only the skipped ones (archive-and-gaps.md).
          ...(job.skipMissing ? (job.live ? [] : ['--keep-fragments']) : ['--abort-on-unavailable-fragments']),
          ...fragmentRetries(true),
          ...(job.forceOverwrites ? ['--force-overwrites'] : []),
        ]
      : [
          ...dirs,
          '-o', trim(LIST_TEMPLATE, o.trimTitle),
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
        ...optionArgs(o, job.kind === 'single' && !!job.live, job.kind === 'single' && !!job.singleConn),
        ...(job.kind === 'single' ? headerArgs(job.headers ?? []) : []),
      ],
    },
    { tag: 'mode', args: mode },
    url,
  ];
}

export const flatten = (segments: Segment[]): string[] => segments.flatMap((s) => s.args);
