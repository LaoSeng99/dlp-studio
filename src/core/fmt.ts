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

/** `刚刚`, `5 分钟前`, `2 小时前`, `昨天 21:30`, `3 天前`, then the date. */
export function fmtAgo(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return `${Math.floor(min / 60)} 小时前`;
  const d = new Date(at);
  const days = Math.round((midnight - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 1) return `昨天 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (days < 7) return `${days} 天前`;
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  return d.getFullYear() === new Date(now).getFullYear() ? md : `${d.getFullYear()}年${md}`;
}

/** `117 / 196 MB`: both sides in the total's unit. */
export function fmtBytesOf(done: number, total: number): string {
  const u = unitOf(total);
  return `${scaled(done, u)} / ${scaled(total, u)} ${UNITS[u]}`;
}
