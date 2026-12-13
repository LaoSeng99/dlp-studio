import type { RunEvent } from '../../shared/events';

export interface ScriptLine {
  delay: number;
  ev: RunEvent;
}

const TITLE = 'Sample Clip';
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

/** Modes a later stage will script; until then the fake rejects them loudly. */
export function unscriptedMode(args: string[]): string | null {
  if (args.includes('-J')) return args.includes('--flat-playlist') ? '-J --flat-playlist' : '-J';
  if (args.includes('--list-extractors')) return '--list-extractors';
  return null;
}

const out = (text: string, delay = 0): ScriptLine => ({ delay, ev: { type: 'line', stream: 'stdout', text } });
const err = (text: string, delay = 0): ScriptLine => ({ delay, ev: { type: 'line', stream: 'stderr', text } });
const exit = (code: number, delay = 0): ScriptLine => ({ delay, ev: { type: 'exit', code, cancelled: false } });

function info(formatId: string, formats: { format_id: string; vcodec: string; acodec: string }[], tick: number): ScriptLine[] {
  const meta = { id: 'fake-id', title: TITLE, duration: 212, extractor_key: 'Generic', format_id: formatId };
  return [
    out(`[info] fake-id: Downloading 1 format(s): ${formatId}`, tick),
    out(`DLPMETA|${JSON.stringify(meta)}`),
    out(`DLPFMTS|${JSON.stringify(formats)}`),
  ];
}

function stream(formatId: string, filename: string, total: number, tick: number, speed: number): ScriptLine[] {
  const lines = [out(`[download] Destination: ${filename}`, tick)];
  for (let step = 0; step <= 10; step++) {
    const downloaded = Math.round((total * step) / 10);
    const progress = {
      status: 'downloading',
      downloaded_bytes: downloaded,
      total_bytes: total,
      speed,
      eta: Math.round((total - downloaded) / speed),
      _percent: step * 10,
      filename,
    };
    lines.push(out(`DLP|${formatId}|${JSON.stringify(progress)}`, tick));
  }
  return lines;
}

function postprocess(name: string, note: string, tick: number): ScriptLine[] {
  return [
    out(`DLPPP|${JSON.stringify({ status: 'started', postprocessor: name })}`, tick),
    out(note),
    out(`DLPPP|${JSON.stringify({ status: 'finished', postprocessor: name })}`, tick * 2),
  ];
}

/** Output shaped like yt-dlp with IO_ARGS. URL markers: `members-only`, `removed` fail; `slow` stretches timing. */
export function downloadScript(args: string[]): ScriptLine[] {
  const url = args[args.length - 1] ?? '';
  const slow = url.includes('slow');
  const tick = slow ? 1500 : 200;
  const speed = slow ? 48_000 : 4_200_000;
  const dir = (valueAfter(args, '-P') ?? DEFAULT_DIR).replace(/[\\/]+$/, '');
  const base = `${dir}\\${TITLE}`;
  const head = out(`[generic] Extracting URL: ${url}`);

  if (url.includes('members-only')) {
    return [
      head,
      err(
        "ERROR: [generic] fake-id: This video is available to this channel's members only. " +
          'Use --cookies-from-browser or --cookies for the authentication.',
        tick,
      ),
      exit(1),
    ];
  }
  if (url.includes('removed')) {
    return [head, err('ERROR: [generic] fake-id: This channel does not exist.', tick), exit(1)];
  }

  const lines: ScriptLine[] = [head];
  let file: string;
  if (args.includes('-x')) {
    const ext = valueAfter(args, '--audio-format') ?? 'opus';
    file = `${base}.${ext}`;
    lines.push(...info('251', [], tick));
    lines.push(...stream('251', `${base}.webm`, 4_718_592, tick, speed));
    lines.push(...postprocess('ExtractAudio', `[ExtractAudio] Destination: ${file}`, tick));
  } else {
    const recode = valueAfter(args, '--recode-video');
    const ext = recode ?? valueAfter(args, '--merge-output-format') ?? 'mkv';
    file = `${base}.${ext}`;
    const formats = [
      { format_id: '137', vcodec: 'avc1.640028', acodec: 'none' },
      { format_id: '140', vcodec: 'none', acodec: 'mp4a.40.2' },
    ];
    lines.push(...info('137+140', formats, tick));
    lines.push(...stream('137', `${base}.f137.mp4`, 52_428_800, tick, speed));
    lines.push(...stream('140', `${base}.f140.m4a`, 3_145_728, tick, speed));
    lines.push(...postprocess('Merger', `[Merger] Merging formats into "${file}"`, tick));
    if (recode) lines.push(...postprocess('VideoConvertor', `[VideoConvertor] Converting video; Destination: ${file}`, tick));
  }
  lines.push(out(`DLPFILE|${file}`, tick), exit(0));
  return lines;
}
