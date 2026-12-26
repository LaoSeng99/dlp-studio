import { type Lang, type Msg, msg } from '../shared/msg';

const UNITS = ['B', 'KB', 'MB', 'GB'] as const;

function unitOf(n: number): number {
  let u = 0;
  while (u < UNITS.length - 1 && Math.abs(n) >= 1024 ** (u + 1)) u++;
  return u;
}

const scaled = (n: number, u: number) => {
  const v = n / 1024 ** u;
  return u >= 3 ? v.toFixed(1) : String(Math.round(v));
};

/** Binary units with Windows' labels (1 MB = 1024² bytes), as Explorer shows sizes. */
export function fmtBytes(n: number): string {
  const u = unitOf(n);
  return `${scaled(n, u)} ${UNITS[u]}`;
}

/** Like fmtBytes, but one decimal below 10 so small files read `9.4 MB` (the card subtitle). */
export function fmtSize(n: number): string {
  const u = unitOf(n);
  const v = n / 1024 ** u;
  return `${u > 0 && v < 10 ? v.toFixed(1) : Math.round(v)} ${UNITS[u]}`;
}

/** yt-dlp's own speed units, as the mock shows them: `3.1 MiB/s`, `850 KiB/s`. */
export function fmtSpeed(bytesPerSec: number): string {
  if (bytesPerSec >= 1024 ** 2) return `${(bytesPerSec / 1024 ** 2).toFixed(1)} MiB/s`;
  return `${Math.round(bytesPerSec / 1024)} KiB/s`;
}

/** `0:03`, `14:48`, `1:24:39`. Used for durations and time left. */
export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
}

/** `21:30` */
export function fmtTime(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** `Dec 3`, with the year once it is not this one. */
export function fmtDate(at: number, now: number, lang: Lang): string {
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }).format(at);
}

/** Minutes, hours, `yesterday 21:30`, days, then the date. */
export function fmtAgo(at: number, now: number, lang: Lang): Msg {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return msg('time.now');
  if (min < 60) return msg('time.minutesAgo', { count: min });
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return msg('time.hoursAgo', { count: Math.floor(min / 60) });
  const days = Math.round((midnight - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 1) return msg('time.yesterdayAt', { time: fmtTime(at) });
  return days < 7 ? msg('time.daysAgo', { count: days }) : fmtDate(at, now, lang);
}

/** `117 / 196 MB`: both sides in the total's unit. */
export function fmtBytesOf(done: number, total: number): string {
  const u = unitOf(total);
  return `${scaled(done, u)} / ${scaled(total, u)} ${UNITS[u]}`;
}
