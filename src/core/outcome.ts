export type ErrorCode =
  | 'login'
  | 'geo'
  | 'denied'
  | 'fragment'
  | 'part-frag'
  | 'unavailable'
  | 'unsupported'
  | 'format'
  | 'server'
  | 'network'
  | 'spawn'
  /** The download finished but the after-check found the file unusable. */
  | 'broken'
  | 'unknown';

export interface TaskError {
  code: ErrorCode;
  message: string;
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

type Rule = { code: ErrorCode; re: RegExp; message: (m: RegExpExecArray) => string };

// Order matters: a 403 on a fragment also ends in "fragment N not found", and denied must win so it is not auto-retried.
const RULES: Rule[] = [
  {
    code: 'login',
    re: /--cookies|\bsign in\b|login required|registered users|members[- ]only/i,
    message: () => '需要登录才能观看，v1 暂不支持 cookies',
  },
  {
    code: 'geo',
    re: /geo[- ]?restrict|available (?:in|from) your (?:country|location)/i,
    message: () => '这个视频在你所在的地区不可用',
  },
  {
    code: 'denied',
    re: /HTTP Error (401|403|410)\b/,
    message: (m) => `链接被拒绝（${m[1]}）：可能已过期、换了网络，或需要来源页`,
  },
  { code: 'fragment', re: /fragment \d+ not found, unable to continue/, message: () => '有片段下载不到，已中止' },
  { code: 'part-frag', re: /\.part-Frag\d+/, message: () => '并发分片的临时文件找不到了' },
  {
    code: 'unavailable',
    re: /video unavailable|is unavailable|has been removed|no longer available|does not exist|private video|HTTP Error 404\b/i,
    message: () => '视频已不可用',
  },
  { code: 'unsupported', re: /Unsupported URL/, message: () => '不支持这个网址' },
  { code: 'format', re: /Requested format is not available/, message: () => '这个视频没有预设要的格式，换个预设或手动选规格' },
  { code: 'server', re: /HTTP Error (5\d\d)\b/, message: (m) => `网站暂时出错（${m[1]}），稍后重试` },
  {
    code: 'network',
    re: /timed? ?out|getaddrinfo|failed to resolve|name resolution|connection (?:reset|refused|aborted)|network is unreachable|urlopen error|WinError 100(?:51|54|60|61)|unable to connect/i,
    message: () => '网络不可用，检查连接后重试',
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
  return { code: 'unknown', message: last ?? `yt-dlp 退出码 ${exitCode ?? '未知'}` };
}

export const spawnFailed = (message: string): TaskError => ({ code: 'spawn', message: `无法启动：${message}` });

function lastNonEmpty(lines: string[]): string | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const s = lines[i].trim();
    if (s) return s;
  }
  return null;
}
