import { describe, expect, it } from 'vitest';
import { collectionFromJson, collectionWatch } from './collection';

/** Line shapes from docs/spikes/stage7-errors.md, names made up. */
const HEAD = ['[site:album] Extracting URL: https://example.com/album/a', '[site:album] a: Downloading webpage'];
const listing = (n: number) => ['[download] Downloading playlist: Mixtape', `[site:album] Playlist Mixtape: Downloading ${n} items of ${n}`, `[download] Downloading item 1 of ${n}`];

const feed = (lines: string[]) => {
  const watch = collectionWatch();
  for (const [i, l] of lines.entries()) {
    const c = watch(l);
    if (c) return { at: i, ...c };
  }
  return null;
};

describe('collectionWatch', () => {
  it('answers when the first entry opens a page of its own', () => {
    expect(feed([...HEAD, ...listing(22), '[site] Extracting URL: https://example.com/track/1'])).toEqual({ at: 5, title: 'Mixtape', count: 22 });
  });

  it('a channel whose entries are its tabs is one too, but its tabs are not counted', () => {
    expect(feed([...HEAD, ...listing(3), '[download] Downloading playlist: Mixtape - Videos'])).toEqual({ at: 5, title: 'Mixtape', count: null });
  });

  it.each<[string, string[]]>([
    ['one video', [...HEAD, '[info] a: Downloading 1 format(s): 18', '[download] Destination: a.mp4']],
    ['a post that holds its videos itself', [...HEAD, ...listing(2), '[info] 1: Downloading 1 format(s): 18', '[download] Downloading item 2 of 2', '[info] 2: Downloading 1 format(s): 18']],
    ['a list of one', [...HEAD, ...listing(1), '[site] Extracting URL: https://example.com/track/1']],
    ['one video in parts', [...HEAD, '[download] Downloading multi_video: Film', '[download] Downloading item 1 of 2', '[site] Extracting URL: https://example.com/part/1']],
    ['a link that leads to another page', [...HEAD, '[site] Extracting URL: https://example.com/v/1', '[info] 1: Downloading 1 format(s): 18']],
    ['an empty feed', [...HEAD, '[download] Downloading playlist: Mixtape', '[site:album] Playlist Mixtape: Downloading 0 items of 0']],
  ])('not for %s', (_name, lines) => {
    expect(feed(lines)).toBeNull();
  });

  it('a list without a title has none', () => {
    const lines = ['[download] Downloading playlist: <Untitled>', '[download] Downloading item 1 of 2', '[site] Extracting URL: https://example.com/1'];
    expect(feed(lines)).toEqual({ at: 2, title: null, count: 2 });
  });
});

describe('collectionFromJson', () => {
  const page = { _type: 'url', url: 'https://example.com/1' };
  const json = (o: object) => JSON.stringify({ _type: 'playlist', title: 'Mixtape', entries: [page, page], ...o });

  it('reads the title and count; a site may give no count', () => {
    expect(collectionFromJson(json({ playlist_count: 22 }))).toEqual({ title: 'Mixtape', count: 22 });
    expect(collectionFromJson(json({}))).toEqual({ title: 'Mixtape', count: null });
    expect(collectionFromJson(json({ title: null, entries: [{ ...page, _type: 'url_transparent' }, page] }))).toEqual({ title: null, count: null });
    expect(collectionFromJson(json({ playlist_count: 3, entries: [{ _type: 'playlist' }, { _type: 'playlist' }] }))).toEqual({ title: 'Mixtape', count: null });
  });

  it('is null for a video, a post holding its videos, a list of one, and no JSON', () => {
    expect(collectionFromJson(JSON.stringify({ id: 'a', title: 'A' }))).toBeNull();
    expect(collectionFromJson(json({ entries: [{ id: '1', formats: [] }, { id: '2', formats: [] }] }))).toBeNull();
    expect(collectionFromJson(json({ entries: [page] }))).toBeNull();
    expect(collectionFromJson('ERROR')).toBeNull();
  });
});
