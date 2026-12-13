export const TITLE = 'Sample Clip';
export const LIVE_TITLE = 'Test Pattern Live';
export const VIDEO_ID = 'fake-id';
export const DURATION = 212;

const MB = 1024 * 1024;

export interface FakeFormat {
  format_id: string;
  ext: string;
  vcodec: string;
  acodec: string;
  height?: number;
  width?: number;
  tbr?: number;
  abr?: number;
  filesize: number | null;
  filesize_approx?: number;
  format_note?: string;
}

const v = (id: string, height: number, vcodec: string, ext: string, mb: number): FakeFormat => ({
  format_id: id, ext, vcodec, acodec: 'none', height, width: Math.round((height * 16) / 9), filesize: Math.round(mb * MB),
  tbr: Math.round((mb * MB * 8) / DURATION / 1000),
});
const a = (id: string, acodec: string, ext: string, abr: number, mb: number): FakeFormat => ({
  format_id: id, ext, vcodec: 'none', acodec, abr, tbr: abr, filesize: Math.round(mb * MB),
});

/** Same streams as the mock's format picker (docs/ui/round2/hybrid.html VS / AS), plus a storyboard to filter out. */
export const FORMATS: FakeFormat[] = [
  { format_id: 'sb0', ext: 'mhtml', vcodec: 'none', acodec: 'none', filesize: null, format_note: 'storyboard' },
  a('249', 'opus', 'webm', 50, 4),
  a('250', 'opus', 'webm', 70, 5.5),
  a('140', 'mp4a.40.2', 'm4a', 128, 10),
  a('251', 'opus', 'webm', 160, 12),
  v('397', 480, 'av01.0.04M.08', 'mp4', 45),
  v('136', 720, 'avc1.4d401f', 'mp4', 150),
  { ...v('137', 1080, 'avc1.640028', 'mp4', 390), filesize: null, filesize_approx: Math.round(390 * MB) },
  v('248', 1080, 'vp9', 'webm', 260),
  v('399', 1080, 'av01.0.08M.08', 'mp4', 190),
  v('313', 2160, 'vp9', 'webm', 1650),
  v('401', 2160, 'av01.0.12M.08', 'mp4', 1100),
];

const byId = (id: string) => FORMATS.find((f) => f.format_id === id)!;

/** Rough stand-in for yt-dlp's selector. null is "Requested format is not available": no pre-merged format here. */
export function selectFormats(spec: string | null): { formatId: string; requested: FakeFormat[] } | null {
  const first = spec?.split('/')[0] ?? 'bv*+ba';
  let ids: string[];
  if (first.startsWith('bestaudio[ext=m4a]')) return { formatId: '140', requested: [] };
  if (first.startsWith('bestaudio') || first === 'ba') return { formatId: '251', requested: [] };
  if (!first.includes('+')) return spec?.includes('/') ? selectFormats(spec.split('/').slice(1).join('/')) : null;
  if (first.includes('vcodec^=avc1')) ids = ['137', '140'];
  else ids = ['401', '251'];
  return { formatId: ids.join('+'), requested: ids.map(byId) };
}

export const sizeOf = (f: FakeFormat) => f.filesize ?? f.filesize_approx ?? 0;

/** A gradient like the mock's `scene()`, so cards have a thumbnail without any real artwork. */
export function thumbnail(url: string): string {
  const pairs = [['#4f7cff', '#1b2a5c'], ['#ff8a4f', '#5c2a1b'], ['#3fbf8f', '#174a38'], ['#b85cff', '#3a1b5c']];
  let h = 0;
  for (const c of url) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [top, bottom] = pairs[h % pairs.length];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>` +
    `<rect width="160" height="90" fill="url(#g)"/><circle cx="${30 + (h % 100)}" cy="30" r="13" fill="#fff" opacity=".55"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function infoJson(url: string, spec: string | null, live: boolean): Record<string, unknown> | null {
  const pick = live ? { formatId: 'hls-live', requested: [] } : selectFormats(spec);
  if (!pick) return null;
  const top = pick.requested.length ? {} : live ? { vcodec: 'avc1', acodec: 'mp4a.40.2' } : byId(pick.formatId);
  const info: Record<string, unknown> = {
    _type: 'video',
    id: VIDEO_ID,
    title: live ? LIVE_TITLE : TITLE,
    uploader: 'Example Uploader',
    // `fakesite` stands for a platform extractor, whose ids are stable unlike Generic's.
    extractor_key: url.includes('fakesite') ? 'FakeSite' : 'Generic',
    webpage_url: url,
    thumbnail: thumbnail(url),
    is_live: live,
    ...(live ? {} : { duration: DURATION }),
    formats: live ? [] : FORMATS,
    ...top,
    format_id: pick.formatId,
  };
  if (pick.requested.length) {
    info.requested_formats = pick.requested;
    info.filesize_approx = pick.requested.reduce((n, f) => n + sizeOf(f), 0);
  }
  return info;
}
