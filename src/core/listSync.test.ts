import { describe, expect, it } from 'vitest';
import {
  aggregateList,
  channelError,
  channelLabel,
  type ChannelEvent,
  type ChannelRun,
  countAgainstArchive,
  type ItemOutcome,
  freeName,
  parseFlatPlaylist,
  parsePlaylistInfo,
  reduceChannel,
  shouldClearRedownload,
  syncEnd,
  syncLine,
  syncStart,
  validateNewList,
} from './listSync';
import { tr } from '../i18n';
import { parseLine } from './runner/parse';

const yt = (id: string, o = {}) => ({ _type: 'url', ie_key: 'Youtube', id, title: `T ${id}`, url: `https://www.youtube.com/watch?v=${id}`, ...o });

describe('parseFlatPlaylist', () => {
  it("flattens a channel root's nested tabs and drops repeats (L1)", () => {
    const p = parseFlatPlaylist({
      title: 'Blender Studio',
      entries: [
        { _type: 'playlist', title: 'Videos', entries: [yt('a'), yt('b')] },
        { _type: 'playlist', title: 'Shorts', entries: [yt('c'), yt('a')] },
      ],
    });
    expect(p?.name).toBe('Blender Studio');
    expect(p?.entries.map((e) => e.key)).toEqual(['youtube a', 'youtube b', 'youtube c']);
  });

  it('tells the banner from the avatar by shape, smallest first (L4)', () => {
    const p = parseFlatPlaylist({
      title: 'x',
      entries: [],
      thumbnails: [
        { url: 'b2', width: 2560, height: 424 },
        { url: 'b1', width: 1060, height: 175 },
        { url: 'bu', id: 'banner_uncropped' },
        { url: 'a1', width: 900, height: 900 },
        { url: 'au', id: 'avatar_uncropped' },
      ],
    });
    expect(p).toMatchObject({ banner: 'b1', avatar: 'a1' });
  });

  it("a playlist without its own images borrows the first video's as banner", () => {
    const p = parseFlatPlaylist({ title: 'x', entries: [yt('a', { thumbnails: [{ url: 't', width: 360, height: 202 }] })] });
    expect(p).toMatchObject({ banner: 't', avatar: null });
  });

  it('entries without an id, or that are playlists themselves, have no key (L3)', () => {
    const p = parseFlatPlaylist({
      title: 'x',
      entries: [
        { _type: 'url_transparent', id: null, ie_key: null, title: 'One', url: 'http://h/one.mp4' },
        { _type: 'url_transparent', id: null, ie_key: null, title: 'Two', url: 'http://h/two.mp4' },
        { _type: 'url', id: 'PL1', ie_key: 'YoutubeTab', url: 'https://www.youtube.com/playlist?list=PL1' },
      ],
    });
    expect(p?.entries.map((e) => e.key)).toEqual([null, null, null]);
  });

  it('a single video is a list of one; null and junk are null; an empty list is fine (L5, L6)', () => {
    const one = parseFlatPlaylist({ _type: 'video', id: 'v', extractor_key: 'Youtube', title: 'V', webpage_url: 'https://y/v' });
    expect(one?.entries).toEqual([{ key: 'youtube v', title: 'V', url: 'https://y/v', live: false }]);
    expect(parseFlatPlaylist(null)).toBeNull();
    expect(parseFlatPlaylist([])).toBeNull();
    expect(parseFlatPlaylist({})).toBeNull();
    expect(parseFlatPlaylist({ title: 'x', entries: [] })?.entries).toEqual([]);
  });
});

describe('parsePlaylistInfo', () => {
  const info = { _type: 'playlist', title: 'Open Movies', playlist_count: 24, webpage_url: 'https://y/playlist?list=PL1' };
  it('takes the name, the size and the playlist’s own link', () => {
    expect(parsePlaylistInfo(info)).toEqual({ name: 'Open Movies', count: 24, url: 'https://y/playlist?list=PL1' });
    expect(parsePlaylistInfo({ ...info, playlist_count: null })?.count).toBeNull();
  });

  it('is null for a single video or a list without a link', () => {
    expect(parsePlaylistInfo({ _type: 'video', title: 'V', webpage_url: 'https://y/watch?v=a' })).toBeNull();
    expect(parsePlaylistInfo({ ...info, webpage_url: undefined })).toBeNull();
    expect(parsePlaylistInfo(null)).toBeNull();
  });

  it('freeName numbers a name that is taken', () => {
    expect(freeName(' 动画 ', ['别的'])).toBe('动画');
    expect(freeName('动画', ['动画', '动画 2'])).toBe('动画 3');
  });
});

describe('countAgainstArchive', () => {
  const entries = parseFlatPlaylist({ title: 'x', entries: [yt('a'), yt('b'), yt('c', { live_status: 'is_live' })] })!.entries;

  it('ignores CR, spaces and lines of other extractors; a live entry is not new', () => {
    expect(countAgainstArchive(entries, ['youtube a\r', ' youtube zzz ', 'vimeo b', ''])).toEqual({ total: 3, recorded: 1, fresh: 1 });
  });

  it('is unknown as soon as one entry has no key', () => {
    expect(countAgainstArchive([...entries, { key: null, title: null, url: null, live: false }], ['youtube a'])).toEqual({ total: 4, recorded: null, fresh: null });
    expect(countAgainstArchive([], [])).toEqual({ total: 0, recorded: 0, fresh: 0 });
  });
});

function outcomes(lines: string[]) {
  let s = syncStart();
  const out: ItemOutcome[] = [];
  for (const l of lines) {
    const r = syncLine(s, parseLine(l));
    s = r.state;
    if (r.ended) out.push(r.ended);
  }
  const end = syncEnd(s);
  if (end.ended) out.push(end.ended);
  return { out, state: end.state };
}
const meta = (id: string) => `DLPMETA|{"id": "${id}", "title": "T ${id}", "extractor_key": "Generic"}`;

describe('syncLine', () => {
  it('splits the output into videos (S2–S5, S11)', () => {
    const { out, state } = outcomes([
      '[download] Downloading playlist: Feed',
      '[download] Downloading item 1 of 5',
      meta('one'),
      'DLPFILE|D:\\One.mp4',
      '[download] Downloading item 2 of 5',
      '[download] two: Two has already been recorded in the archive',
      '[download] Downloading item 3 of 5',
      'ERROR: [generic] missing: Unable to download webpage: HTTP Error 404: Not Found',
      '[download] Downloading item 4 of 5',
      meta('four'),
      '[download] D:\\Four.mp4 has already been downloaded',
      'DLPFILE|D:\\Four.mp4',
      '[download] Downloading item 5 of 5',
      '[download] Live does not pass filter (!is_live), skipping ..',
      '[download] Finished downloading playlist: Feed',
    ]);
    expect(out.map((o) => o.kind)).toEqual(['added', 'archived', 'failed', 'existing', 'filtered']);
    expect(out[0]).toMatchObject({ file: 'D:\\One.mp4', meta: { id: 'one' } });
    expect(out[2]).toMatchObject({ errorId: 'missing', error: { code: 'unavailable' } });
    expect(state.seen).toBe(5);
  });

  it('a missing fragment fails that video with its own error (S10)', () => {
    const { out } = outcomes([
      '[download] Downloading item 1 of 2',
      meta('gap'),
      'ERROR: ',
      '[download] Got error: HTTP Error 404: Not Found. Giving up after 10 retries',
      'ERROR: fragment 2 not found, unable to continue',
      '[download] Downloading item 2 of 2',
      meta('one'),
      'DLPFILE|D:\\One.mp4',
    ]);
    expect(out).toMatchObject([{ kind: 'failed', errorId: 'gap', error: { code: 'fragment' } }, { kind: 'added' }]);
  });

  it('resuming a merge whose first stream was done is still a new video', () => {
    const { out } = outcomes(['[download] Downloading item 1 of 1', '[download] D:\\V.f137.mp4 has already been downloaded', 'DLPFILE|D:\\V.mp4']);
    expect(out[0].kind).toBe('added');
  });

  it('the item line of a nested tab is not a video', () => {
    const { out } = outcomes(['[download] Downloading item 1 of 3', '[download] Downloading item 1 of 140', 'DLPFILE|D:\\V.mp4', '[download] Downloading item 2 of 3']);
    expect(out).toHaveLength(1);
  });

  it('a single video prints no item line but still counts', () => {
    expect(outcomes([meta('v'), 'DLPFILE|D:\\V.mp4']).out.map((o) => o.kind)).toEqual(['added']);
  });

  it("errors before the first video are the channel's own", () => {
    const { out, state } = outcomes(['WARNING: x', 'ERROR: [youtube:tab] @gone: Unable to download API page: HTTP Error 404: Not Found']);
    expect(out).toEqual([]);
    expect(state.seen).toBe(0);
    expect(tr(channelError(state.head, 1))).toBe('频道不存在或已被删除，其他频道不受影响');
    expect(tr(channelError(['ERROR: [x] y: getaddrinfo failed'], 1))).toBe('网络不可用，检查连接后重试');
  });
});

const wait: ChannelEvent = { type: 'wait', mode: 'sync', redownload: false };
const item = (kind: 'added' | 'archived' | 'filtered'): ChannelEvent =>
  ({ type: 'item', outcome: kind === 'added' ? { kind, meta: null, file: 'x' } : { kind } });
const run = (...evs: ChannelEvent[]) => evs.reduce<ChannelRun | undefined>(reduceChannel, undefined)!;

describe('reduceChannel', () => {
  it('counts only new videos towards n', () => {
    const r = run(wait, { type: 'listing' }, { type: 'syncing', counts: { total: 5, recorded: 3, fresh: 2 } }, item('archived'), item('added'), item('filtered'));
    expect(r).toMatchObject({ phase: 'dl', i: 1, n: 2, result: { added: 1, skipped: 1, failed: 0, live: 1 } });
  });

  it('goes through every video when redownloading or when the listing has no ids', () => {
    const redo = run({ ...wait, redownload: true } as ChannelEvent, { type: 'syncing', counts: { total: 5, recorded: 3, fresh: 2 } }, item('added'));
    expect(redo).toMatchObject({ i: 1, n: 5 });
    const noIds = run(wait, { type: 'syncing', counts: { total: 4, recorded: null, fresh: null } }, item('archived'));
    expect(noIds).toMatchObject({ i: 1, n: 4 });
  });

  it('i never passes n when the estimate was low', () => {
    expect(run(wait, { type: 'syncing', counts: { total: 1, recorded: 0, fresh: 1 } }, item('added'), item('added')).i).toBe(1);
  });

  it('events that do not fit return the same run', () => {
    const done = run(wait, { type: 'done' });
    expect(reduceChannel(done, item('added'))).toBe(done);
    const busy = run(wait);
    expect(reduceChannel(busy, wait)).toBe(busy);
    expect(reduceChannel(undefined, { type: 'done' })).toBeUndefined();
  });
});

describe('lists of runs', () => {
  const redo: ChannelEvent = { type: 'wait', mode: 'sync', redownload: true };

  it('names the downloading channel first', () => {
    const runs = { a: run(wait), b: run(wait, { type: 'syncing', counts: { total: 1, recorded: 0, fresh: 1 } }), c: run(wait, { type: 'done' }) };
    expect(aggregateList(['a', 'b', 'c'], runs)).toEqual({ busy: true, current: 'b' });
    expect(aggregateList(['c', 'zzz'], runs)).toEqual({ busy: false, current: null });
  });

  it('clears 重新下载 after a finished sync, failures included, but not after a stop', () => {
    const done = run(redo, { type: 'done' });
    expect(shouldClearRedownload(['a', 'b'], { a: done, b: run(redo, { type: 'failed', error: 'x' }) })).toBe(true);
    expect(shouldClearRedownload(['a', 'b'], { a: done, b: run(redo) })).toBe(false);
    expect(shouldClearRedownload(['a', 'b'], { a: done, b: run(redo, { type: 'stopped' }) })).toBe(false);
    expect(shouldClearRedownload(['a'], { a: run(redo, { type: 'failed', error: 'x' }) })).toBe(false);
    expect(shouldClearRedownload(['a'], { a: run(wait, { type: 'done' }) })).toBe(false);
  });
});

describe('validateNewList', () => {
  const d = { name: ' 动画短片 ', presetId: 'video-best', dir: '', dirTouched: false, urls: '' };

  it('the folder follows the trimmed name until touched, with characters Windows refuses replaced', () => {
    expect(validateNewList(d, [], 'D:\\Videos\\')).toMatchObject({ problem: null, dir: 'D:\\Videos\\动画短片' });
    expect(validateNewList({ ...d, name: 'a/b' }, [], 'D:\\Videos').dir).toBe('D:\\Videos\\a_b');
    expect(validateNewList({ ...d, dirTouched: true, dir: ' E:\\x ' }, [], 'D:\\Videos').dir).toBe('E:\\x');
  });

  it('refuses an empty or taken name and a relative folder', () => {
    expect(tr(validateNewList({ ...d, name: ' ' }, [], 'D:\\V').problem!)).toBe('填一个名字');
    expect(tr(validateNewList(d, ['动画短片'], 'D:\\V').problem!)).toContain('已经有叫');
    expect(tr(validateNewList({ ...d, dirTouched: true, dir: 'Videos' }, [], 'D:\\V').problem!)).toContain('完整路径');
    expect(validateNewList({ ...d, dirTouched: true, dir: '\\\\nas\\media' }, [], 'D:\\V').problem).toBeNull();
  });

  it('drops repeats and counts lines that are not links', () => {
    expect(validateNewList({ ...d, urls: 'https://a.example/@x\r\nnot a link\n\nhttps://a.example/@x' }, [], 'D:\\V')).toMatchObject({ urls: ['https://a.example/@x'], ignored: 1 });
  });
});

it('channelLabel shortens a link', () => {
  expect(channelLabel('https://example.com/@open-movie-studio/')).toBe('open-movie-studio');
  expect(channelLabel('https://example.com/playlist?list=x')).toBe('playlist?list=x');
  expect(channelLabel('https://example.com/')).toBe('example.com/');
});
