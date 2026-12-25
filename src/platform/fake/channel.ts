import { thumbnail } from './fixtures';

export interface FakeVideo {
  id: string;
  title: string;
  url: string;
  live: boolean;
  fails: boolean;
}

const TITLES = ['Sintel', 'Tears of Steel', 'Elephants Dream', 'Big Buck Bunny', 'Spring', 'Cosmos Laundromat'];

const slugOf = (url: string): string => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`.replace(/^\/@?/, '').replace(/[^\w-]+/g, '-') || u.hostname;
};

/** URL markers: `empty`, `one-fails` (the third video), `with-live` (the first is live), `twins` (two share a title). */
export function videosOf(url: string): FakeVideo[] {
  if (url.includes('empty')) return [];
  const slug = slugOf(url);
  return TITLES.slice(0, 4).map((title, i) => {
    const id = `${slug}-${i + 1}`;
    return {
      id,
      title: url.includes('twins') && i === 1 ? TITLES[0] : title,
      url: `https://example.com/watch?v=${id}`,
      live: url.includes('with-live') && i === 0,
      fails: url.includes('one-fails') && i === 2,
    };
  });
}

export const channelName = (url: string): string => slugOf(url).replace(/-/g, ' ');

/** `-J --flat-playlist --playlist-items 0`. `list=gone` answers as the video alone, as yt-dlp does (stage7-errors.md). */
export function playlistJson(url: string): Record<string, unknown> {
  const list = new URL(url).searchParams.get('list');
  if (list === 'gone') return { _type: 'video', id: 'fake-id', title: 'Sample Clip', webpage_url: url };
  if (!list) return { _type: 'playlist', id: slugOf(url), title: channelName(url), playlist_count: 3, webpage_url: url, entries: [] };
  return { _type: 'playlist', id: list, title: 'Open Movie Projects', playlist_count: 24, webpage_url: `https://example.com/playlist?list=${list}`, entries: [] };
}

/** `-J --flat-playlist`. `no-ids` lists like an RSS feed (stage5-lists.md L3); `tabs` nests like a channel root (L1). */
export function flatJson(url: string): Record<string, unknown> {
  const entries = videosOf(url).map((v) => ({
    _type: 'url',
    id: url.includes('no-ids') ? null : v.id,
    ie_key: url.includes('no-ids') ? null : 'FakeSite',
    title: v.title,
    url: v.url,
    live_status: v.live ? 'is_live' : null,
  }));
  return {
    _type: 'playlist',
    id: slugOf(url),
    title: channelName(url),
    thumbnails: [
      { url: thumbnail(url), width: 1060, height: 175 },
      { url: thumbnail(`${url}#avatar`), width: 900, height: 900 },
    ],
    entries: url.includes('tabs') ? [{ _type: 'playlist', title: 'Videos', entries }] : entries,
  };
}
