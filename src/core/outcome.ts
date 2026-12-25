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
// The bot check carries the cookies hint too, and Cloudflare's text has a 403 in it (docs/spikes/stage7-errors.md).
const RULES: Rule[] = [
  { code: 'bot', re: /not a bot|captcha/i, message: () => '网站怀疑这是自动下载，过一阵或换个网络再试' },
  { code: 'login', re: /confirm your age/i, message: () => '有年龄限制，要登录才能观看，v1 暂不支持 cookies' },
  { code: 'drm', re: /\bDRM[ -]protect/i, message: () => '视频有 DRM 保护，不能下载' },
  { code: 'upcoming', re: /live event will begin|\bpremieres in\b/i, message: () => '还没开播，开播后再试' },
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
  { code: 'blocked', re: /Cloudflare anti-bot/i, message: () => '被网站的 Cloudflare 防护拦住了，换一个开了「浏览器伪装」的预设再试' },
  {
    code: 'denied',
    re: /HTTP Error (401|403|410)\b/,
    message: (m) => `链接被拒绝（${m[1]}）：可能已过期、换了网络，或需要来源页`,
  },
  { code: 'disk', re: /No space left|\[Errno 28\]|WinError 112\b/i, message: () => '磁盘空间不够了，腾出空间后重试' },
  { code: 'fragment', re: /fragment \d+ not found, unable to continue/, message: () => '有片段下载不到，已中止' },
  { code: 'part-frag', re: /\.part-Frag\d+/, message: () => '并发分片的临时文件找不到了' },
  { code: 'rate', re: /HTTP Error 429\b|rate-limited/i, message: () => '请求太频繁，被网站限制了，过一阵再试' },
  { code: 'disk', re: /WinError 32\b/, message: () => '文件正被别的程序占用，关掉它再重试' },
  // Windows says the same for a locked file and a folder without permission.
  { code: 'disk', re: /unable to open for writing: \[Errno 13\]/, message: () => '写不进文件：可能被别的程序占用，或者没有这个文件夹的权限' },
  { code: 'disk', re: /Unable to create directory: \[WinError 3\]/, message: () => '找不到保存的位置，检查那个磁盘是不是没接上' },
  { code: 'disk', re: /WinError 5\]|Unable to create directory/, message: () => '写不进保存的文件夹：没有权限，或者那里已经有同名文件' },
  {
    code: 'unavailable',
    re: /video unavailable|is unavailable|has been removed|no longer available|does not exist|private video|HTTP Error 404\b/i,
    message: () => '视频已不可用',
  },
  { code: 'unsupported', re: /Unsupported URL/, message: () => '不支持这个网址' },
  { code: 'format', re: /Requested format is not available/, message: () => '这个视频没有预设要的格式，换个预设或手动选规格' },
  { code: 'server', re: /HTTP Error (5\d\d)\b/, message: (m) => `网站暂时出错（${m[1]}），稍后重试` },
  { code: 'cert', re: /CERTIFICATE_VERIFY_FAILED/, message: () => '网站的安全证书通不过检查，也可能是代理或杀毒软件换掉了证书' },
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

export const noFile = (): TaskError => ({ code: 'empty', message: '这个链接里没有找到可以下载的视频' });

export const spawnFailed = (message: string): TaskError => ({ code: 'spawn', message: `无法启动：${message}` });

function lastNonEmpty(lines: string[]): string | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const s = lines[i].trim();
    if (s) return s;
  }
  return null;
}
