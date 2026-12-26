import { type Msg, msg } from '../shared/msg';

export type ErrorCode =
  | 'bot'
  | 'login'
  | 'drm'
  | 'upcoming'
  | 'geo'
  /** Refused by Cloudflare: a new link does not help, unlike `denied`. */
  | 'blocked'
  | 'denied'
  | 'disk'
  | 'fragment'
  | 'part-frag'
  | 'rate'
  | 'cert'
  | 'unavailable'
  | 'unsupported'
  | 'format'
  | 'server'
  | 'network'
  | 'spawn'
  /** The download finished but the after-check found the file unusable. */
  | 'broken'
  /** Exit 0 without a file: a page that lists nothing. */
  | 'empty'
  | 'unknown';

export interface TaskError {
  code: ErrorCode;
  /** Text on tasks saved before 2026-12-26. */
  message: Msg;
}

/** yt-dlp sometimes prints a bare `ERROR: ` and puts the text on the next line (docs/spikes/retry-fragments.md #3). */
export function errorLines(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('ERROR:')) continue;
    let text = line.slice('ERROR:'.length).trim();
    if (!text && i + 1 < lines.length) text = lines[++i].trim();
    if (text) out.push(text);
  }
  return out;
}

type Rule = { code: ErrorCode; re: RegExp; message: (m: RegExpExecArray) => Msg };

// Order matters: a 403 on a fragment also ends in "fragment N not found", and denied must win so it is not auto-retried.
// The bot check carries the cookies hint too, and Cloudflare's text has a 403 in it (docs/spikes/stage7-errors.md).
const RULES: Rule[] = [
  { code: 'bot', re: /not a bot|captcha/i, message: () => msg('error.bot') },
  { code: 'login', re: /confirm your age/i, message: () => msg('error.age') },
  { code: 'drm', re: /\bDRM[ -]protect/i, message: () => msg('error.drm') },
  { code: 'upcoming', re: /live event will begin|\bpremieres in\b/i, message: () => msg('error.upcoming') },
  {
    code: 'login',
    re: /--cookies|\bsign in\b|login required|registered users|members[- ]only/i,
    message: () => msg('error.login'),
  },
  {
    code: 'geo',
    re: /geo[- ]?restrict|available (?:in|from) your (?:country|location)/i,
    message: () => msg('error.geo'),
  },
  { code: 'blocked', re: /Cloudflare anti-bot/i, message: () => msg('error.blocked') },
  {
    code: 'denied',
    re: /HTTP Error (401|403|410)\b/,
    message: (m) => msg('error.denied', { status: m[1] }),
  },
  { code: 'disk', re: /No space left|\[Errno 28\]|WinError 112\b/i, message: () => msg('error.diskFull') },
  { code: 'fragment', re: /fragment \d+ not found, unable to continue/, message: () => msg('error.fragment') },
  { code: 'part-frag', re: /\.part-Frag\d+/, message: () => msg('error.partFrag') },
  { code: 'rate', re: /HTTP Error 429\b|rate-limited/i, message: () => msg('error.rate') },
  { code: 'disk', re: /WinError 32\b/, message: () => msg('error.fileInUse') },
  // Windows says the same for a locked file and a folder without permission.
  { code: 'disk', re: /unable to open for writing: \[Errno 13\]/, message: () => msg('error.cannotWrite') },
  { code: 'disk', re: /Unable to create directory: \[WinError 3\]/, message: () => msg('error.noDrive') },
  { code: 'disk', re: /WinError 5\]|Unable to create directory/, message: () => msg('error.noFolder') },
  {
    code: 'unavailable',
    re: /video unavailable|is unavailable|has been removed|no longer available|does not exist|private video|HTTP Error 404\b/i,
    message: () => msg('error.unavailable'),
  },
  { code: 'unsupported', re: /Unsupported URL/, message: () => msg('error.unsupported') },
  { code: 'format', re: /Requested format is not available/, message: () => msg('error.format') },
  { code: 'server', re: /HTTP Error (5\d\d)\b/, message: (m) => msg('error.server', { status: m[1] }) },
  { code: 'cert', re: /CERTIFICATE_VERIFY_FAILED/, message: () => msg('error.cert') },
  {
    code: 'network',
    re: /timed? ?out|getaddrinfo|failed to resolve|name resolution|connection (?:reset|refused|aborted)|network is unreachable|urlopen error|WinError 100(?:51|54|60|61)|unable to connect/i,
    message: () => msg('error.network'),
  },
];

export function humanizeError(lines: string[], exitCode: number | null = null): TaskError {
  const errors = errorLines(lines);
  for (const rule of RULES) {
    for (const text of errors) {
      const m = rule.re.exec(text);
      if (m) return { code: rule.code, message: rule.message(m) };
    }
  }
  const last = errors.length > 0 ? errors[errors.length - 1] : lastNonEmpty(lines);
  return { code: 'unknown', message: last ?? (exitCode === null ? msg('error.exitCodeUnknown') : msg('error.exitCode', { code: exitCode })) };
}

export const noFile = (): TaskError => ({ code: 'empty', message: msg('error.noFile') });

export const spawnFailed = (why: string): TaskError => ({ code: 'spawn', message: msg('error.spawn', { why }) });

function lastNonEmpty(lines: string[]): string | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const s = lines[i].trim();
    if (s) return s;
  }
  return null;
}
