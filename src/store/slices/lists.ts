import { buildArgs, tempDirOf } from '../../core/args/build';
import { URL_PLACEHOLDER } from '../../core/args/display';
import type { Paths, Preset, Segment } from '../../core/args/types';
import {
  aggregateList,
  archiveKey,
  channelError,
  type ChannelCounts,
  type ChannelEvent,
  type ChannelRun,
  countAgainstArchive,
  type FlatPlaylist,
  freeName,
  isBusy,
  type ItemOutcome,
  type ListEntry,
  listNameProblem,
  type NewListDraft,
  parseFlatPlaylist,
  reduceChannel,
  shouldClearRedownload,
  syncEnd,
  syncLine,
  syncStart,
  validateNewList,
} from '../../core/listSync';
import { spawnFailed } from '../../core/outcome';
import { kindOfPreset } from '../../core/queue';
import { parseLine } from '../../core/runner/parse';
import type { Settled } from '../../core/runner/pool';
import type { Settings } from '../../core/settings';
import { channelTempKey, extractUrls, normalizeUrl } from '../../core/urls';
import type { ListItemRow, ListRow } from '../../platform/types';
import { t } from '../../i18n';
import { type Msg, msg } from '../../shared/msg';
import type { AppPaths } from '../../shared/paths';
import { listHistoryRow, withRealSize } from '../effects';
import { type AppState, errText, type Slice } from '../types';
import { presetFor } from './presets';
import { NO_URL_TOAST, readPlaylist } from './queue';

export type { ListItemRow, ListRow };

export const CHANNEL_DUPLICATE_TOAST = msg('toast.channelDuplicate');
export const CHANNEL_ADDED_TOAST = msg('toast.channelAdded');
export const CHANNEL_STOPPED_TOAST = msg('toast.channelStopped');
export const LIST_DELETED_TOAST = msg('toast.listDeleted');
export const NEW_LIST_OPEN_TOAST = msg('toast.newListOpen');

/** What the new-list window starts with. */
export interface NewListStart {
  draft: Partial<NewListDraft>;
  /** The queue card this playlist came from; the new list holds its video too, so creating it removes the card. */
  replaces: string | null;
  /** The pasted page's name is still being read; it arrives in `draft.name`. */
  naming?: boolean;
}

export interface ListsSlice {
  lists: Record<string, ListRow>;
  listOrder: string[];
  currentListId: string | null;
  channels: Record<string, ListItemRow>;
  /** Channel ids of each list, in the order they were added. */
  channelIds: Record<string, string[]>;
  /** What each channel is doing, or did last since the app started. Not kept across restarts. */
  runs: Record<string, ChannelRun>;
  /** Set while the new-list window is open. */
  newList: NewListStart | null;
  loadLists(): Promise<void>;
  /** After the queue is saved: ignores the exits of the processes being killed. */
  closeLists(): void;
  selectList(id: string): void;
  openNewList(from?: NewListStart): void;
  /** Pasted links to whole playlists or channels: opens the window with them filled in. A single one is also asked for its name.
   * False when the window is already open. */
  openListPages(urls: string[]): boolean;
  closeNewList(): void;
  /** Resolves with why it refused, or null once created; its channels are then checked. */
  createList(d: NewListDraft): Promise<Msg | null>;
  /** Returns why it refused, or null. The folder keeps its name. */
  renameList(id: string, name: string): Msg | null;
  setListDir(id: string, dir: string): void;
  /** False when it could not be saved. */
  setListPreset(id: string, presetId: string): Promise<boolean>;
  setRedownload(id: string, on: boolean): void;
  /** Stops its channels first. Deletes the record and the archive; downloaded files stay. */
  deleteList(id: string): Promise<void>;
  /** Adds every link in the text and checks them. Returns how many were added. */
  addChannels(listId: string, text: string): number;
  /** Not while it is busy. The archive stays, so adding it back downloads nothing twice. */
  removeChannel(id: string): void;
  checkChannels(ids: string[]): void;
  syncChannels(ids: string[]): void;
  stopChannel(id: string): void;
}

const checkId = (id: string) => `ch:${id}:check`;
const syncId = (id: string) => `ch:${id}:sync`;
/** The key of a channel's download in the progress store. */
export const channelProgressId = (id: string) => `ch:${id}`;

/** The folder a new list goes under, before its name is added. */
export const listRoot = (p: Preset, s: Settings): string => (kindOfPreset(p.base) === 'music' ? s.musicDir : s.videoDir);

type ListLike = Pick<ListRow, 'id' | 'outputDir' | 'redownloadNext'>;

const argPaths = (paths: AppPaths, outputDir: string): Paths => ({ bin: paths.bin, cache: paths.cache, outputDir, archivesDir: paths.archives });
const checkSegments = (l: ListLike, p: Preset, url: string, paths: AppPaths) => buildArgs({ kind: 'list-check', url }, p, argPaths(paths, l.outputDir));
const syncSegments = (l: ListLike, p: Preset, url: string, temp: string, paths: AppPaths) =>
  buildArgs({ kind: 'list', url, listId: l.id, redownload: l.redownloadNext, temp }, p, argPaths(paths, l.outputDir));

const NO_CHANNEL = { url: 'https://example.invalid/', key: '00000000' };

/** The two commands a sync runs for a channel, built by the same calls; without a channel its link and temp folder are placeholders. */
export function previewListCommands(l: ListLike, preset: Preset, channel: Pick<ListItemRow, 'id' | 'url'> | null, paths: AppPaths): { check: Segment[]; sync: Segment[] } {
  const url = channel?.url ?? NO_CHANNEL.url;
  const key = channel?.id ? channelTempKey(channel.id) : NO_CHANNEL.key;
  const hash = t('command.hashPlaceholder');
  const mask = (segs: Segment[]) =>
    segs.map((s) => ({
      ...s,
      args: s.args.map((a) => (!channel && s.tag === 'url' ? URL_PLACEHOLDER : !channel?.id && a.startsWith('temp:') ? a.replace(NO_CHANNEL.key, hash) : a)),
    }));
  return { check: mask(checkSegments(l, preset, url, paths)), sync: mask(syncSegments(l, preset, url, key, paths)) };
}

export const createListsSlice: Slice<ListsSlice> = (set, get, { platform, pools, progress }) => {
  let closing = false;
  const { lists: db, history } = platform.db;
  const toast = (m: Msg) => get().showToast(m);
  const saved = (p: Promise<unknown>): Promise<boolean> =>
    p.then(
      () => true,
      (e) => (toast(msg('toast.listNotSaved', { why: errText(e) })), false),
    );

  /** One check or sync of a channel, from the click to the end of its last process. */
  interface Session {
    inPool: string | null;
    stopped: boolean;
    done: Promise<void>;
    finish(): void;
  }
  const sessions = new Map<string, Session>();
  /** One at a time: a video's success takes the place of its earlier failure, so the order counts. */
  let writing: Promise<unknown> = Promise.resolve();
  /** New videos of the sync round a list is in, for the one notification at its end. */
  const roundAdded = new Map<string, number>();

  const dispatch = (id: string, ev: ChannelEvent) => {
    if (closing) return;
    const prev = get().runs[id];
    const next = reduceChannel(prev, ev);
    if (next && next !== prev) set({ runs: { ...get().runs, [id]: next } });
  };
  const patchList = async (id: string, p: Partial<ListRow>): Promise<boolean> => {
    const l = get().lists[id];
    if (!l) return true;
    set({ lists: { ...get().lists, [id]: { ...l, ...p } } });
    return saved(db.update(id, p));
  };
  const showChannel = (id: string, p: Partial<ListItemRow>) => {
    const c = get().channels[id];
    if (c) set({ channels: { ...get().channels, [id]: { ...c, ...p } } });
  };
  const patchChannel = (id: string, p: Partial<ListItemRow>) => {
    if (!get().channels[id]) return;
    showChannel(id, p);
    void saved(db.updateItem(id, p));
  };

  const dropTemp = (channelId: string, outputDir: string) =>
    platform.files.removeTemp(tempDirOf(outputDir, channelTempKey(channelId))).catch((e) => toast(msg('toast.tempNotRemoved', { why: errText(e) })));

  const recount = async (c: ListItemRow, entries: ListEntry[]): Promise<ChannelCounts> => {
    const counts = countAgainstArchive(entries, await platform.archive.read(c.listId));
    patchChannel(c.id, counts);
    return counts;
  };

  /** Every way a session ends: the final event, then what only a finished round may do. */
  const end = (id: string, ev: ChannelEvent) => {
    const s = sessions.get(id);
    dispatch(id, ev);
    sessions.delete(id);
    const c = get().channels[id];
    const r = get().runs[id];
    if (c && r && !closing) {
      if (r.phase === 'done') {
        const at = Date.now();
        patchChannel(id, { lastSyncedAt: at });
        void patchList(c.listId, { lastSyncedAt: at });
      }
      const ids = get().channelIds[c.listId] ?? [];
      if (r.redownload && get().lists[c.listId]?.redownloadNext && shouldClearRedownload(ids, get().runs)) void patchList(c.listId, { redownloadNext: false });
      roundAdded.set(c.listId, (roundAdded.get(c.listId) ?? 0) + (r.mode === 'sync' ? r.result.added : 0));
      if (!aggregateList(ids, get().runs).busy) {
        const added = roundAdded.get(c.listId) ?? 0;
        roundAdded.delete(c.listId);
        const l = get().lists[c.listId];
        if (l && added > 0 && get().settings.notifyOnDone) platform.notify.notify(t('notify.listDone'), t('notify.listAdded', { name: l.name, count: added })).catch(() => {});
      }
    }
    if (ev.type === 'stopped') toast(CHANNEL_STOPPED_TOAST);
    s?.finish();
  };

  const ended = (r: Settled) => ({
    cancelled: r.kind === 'removed' || (r.kind === 'exit' && r.cancelled),
    code: r.kind === 'exit' ? r.code : null,
    spawnError: r.kind === 'error' ? spawnFailed(r.message).message : null,
  });

  /** Runs `then` for a session still wanted; a failure in it ends the session instead of leaving it busy. */
  const proceed = (id: string, s: Session, then: () => Promise<void>) => {
    if (closing) return s.finish();
    then().catch((e) => end(id, { type: 'failed', error: errText(e) }));
  };

  const begin = (ids: string[], mode: 'check' | 'sync') => {
    const { paths, channels, lists } = get();
    if (!paths) throw new Error('the app has not booted yet');
    for (const id of ids) {
      const c = channels[id];
      const l = c && lists[c.listId];
      if (!l || sessions.has(id)) continue;
      let finish = () => {};
      const done = new Promise<void>((resolve) => (finish = resolve));
      const s: Session = { inPool: checkId(id), stopped: false, done, finish };
      sessions.set(id, s);
      dispatch(id, { type: 'wait', mode, redownload: mode === 'sync' && l.redownloadNext });
      enqueueCheck(id, s, l, c, paths, mode);
    }
  };

  function enqueueCheck(id: string, s: Session, l: ListRow, c: ListItemRow, paths: AppPaths, mode: 'check' | 'sync') {
    const stdout: string[] = [];
    const stderr: string[] = [];
    pools.download.enqueue({
      id: checkId(id),
      segments: checkSegments(l, presetFor(get(), l.presetId), c.url, paths),
      onStart: () => dispatch(id, { type: 'listing' }),
      onEvent: (ev) => {
        if (ev.type === 'line') (ev.stream === 'stdout' ? stdout : stderr).push(ev.text);
      },
      onSettled: (r) =>
        proceed(id, s, async () => {
          s.inPool = null;
          const x = ended(r);
          if (x.cancelled) return end(id, { type: 'stopped' });
          if (x.spawnError) return end(id, { type: 'failed', error: x.spawnError });
          const flat = readFlat(stdout.join('\n'));
          if (x.code !== 0 || !flat) return end(id, { type: 'failed', error: channelError(stderr, x.code) });
          patchChannel(id, { name: flat.name, avatar: flat.avatar, banner: flat.banner });
          const counts = await recount(c, flat.entries);
          if (s.stopped) return end(id, { type: 'stopped' });
          if (mode === 'check') return end(id, { type: 'checked' });
          const redownload = !!get().runs[id]?.redownload;
          if (counts.fresh === 0 && !redownload) return end(id, { type: 'done' });
          dispatch(id, { type: 'listed' });
          enqueueSync(id, s, { ...(get().lists[l.id] ?? l), redownloadNext: redownload }, c, paths, flat.entries, counts);
        }),
    });
  }

  function enqueueSync(id: string, s: Session, l: ListRow, c: ListItemRow, paths: AppPaths, entries: ListEntry[], counts: ChannelCounts) {
    const preset = presetFor(get(), l.presetId);
    const segments = syncSegments(l, preset, c.url, channelTempKey(id), paths);
    const kind = kindOfPreset(preset.base);
    let state = syncStart();
    /** Archive lines yt-dlp did not write, because a redownload runs without the archive. */
    const missed: string[] = [];

    const onItem = (o: ItemOutcome) => {
      // The next video starts from 0, not from this one's last percent.
      progress.settle(channelProgressId(id));
      dispatch(id, { type: 'item', outcome: o });
      if (o.kind === 'archived' || o.kind === 'filtered') return;
      if (o.kind !== 'failed') {
        if (l.redownloadNext) {
          if (o.meta?.extractor && o.meta.id) missed.push(archiveKey(o.meta.extractor, o.meta.id));
        } else {
          const now = get().channels[id];
          if (now?.recorded != null && now.fresh) showChannel(id, { recorded: now.recorded + 1, fresh: now.fresh - 1 });
        }
        if (o.kind === 'existing') return;
      }
      const vid = o.meta?.id ?? (o.kind === 'failed' ? o.errorId : null);
      const entry = vid === null ? undefined : entries.find((e) => e.key?.endsWith(` ${vid}`));
      const row = listHistoryRow(o, { listId: l.id, presetId: l.presetId, kind, channelUrl: c.url, entry, argsJson: JSON.stringify(segments) });
      writing = writing
        .then(() => withRealSize(platform, row))
        .then((r) => history.insertFromList(r))
        .then(get().historyChanged)
        .catch((e) => toast(msg('toast.historyNotSaved', { why: errText(e) })));
    };

    s.inPool = syncId(id);
    // Not awaited: yt-dlp creates the folder itself, and hiding its parent works before or after.
    platform.files.prepareTemp(tempDirOf(l.outputDir, channelTempKey(id))).catch(() => {});
    pools.download.enqueue({
      id: syncId(id),
      segments,
      onStart: () => dispatch(id, { type: 'syncing', counts }),
      onEvent: (ev) => {
        if (ev.type !== 'line' || closing) return;
        const line = parseLine(ev.text);
        if (line.kind === 'progress') {
          const { percent, downloadedBytes: downloaded, totalBytes: total, speed, eta } = line;
          return progress.push(channelProgressId(id), { percent, downloaded, total, speed, eta });
        }
        if (line.kind === 'meta' && line.meta.title) dispatch(id, { type: 'current', title: line.meta.title });
        const step = syncLine(state, line);
        state = step.state;
        if (step.ended) onItem(step.ended);
      },
      onSettled: (r) => {
        progress.settle(channelProgressId(id));
        proceed(id, s, async () => {
          s.inPool = null;
          const x = ended(r);
          const last = syncEnd(state);
          state = last.state;
          // Killed half way, the video in progress has not failed.
          if (last.ended && !(x.cancelled && last.ended.kind === 'failed')) onItem(last.ended);
          if (missed.length > 0) await platform.archive.add(l.id, missed);
          await recount(c, entries);
          const run = get().runs[id];
          const gaveUp = x.code !== 0 && run?.result.failed === 0 && (run.i < run.n || state.seen === 0);
          // Kept after a stop or a failure so the next sync resumes, unless the list has moved to another folder meanwhile.
          const moved = get().lists[l.id]?.outputDir !== l.outputDir;
          if ((!x.cancelled && !x.spawnError && x.code === 0) || moved) await dropTemp(id, l.outputDir);
          if (x.cancelled) return end(id, { type: 'stopped' });
          if (x.spawnError) return end(id, { type: 'failed', error: x.spawnError });
          // Exit 1 with failed videos is a finished sync (stage5-lists.md S4); without any and with videos left, yt-dlp itself gave up.
          if (gaveUp) return end(id, { type: 'failed', error: channelError(state.head, x.code) });
          end(id, { type: 'done' });
        });
      },
    });
  }

  const stop = (id: string) => {
    const s = sessions.get(id);
    if (!s || s.stopped) return;
    s.stopped = true;
    // Between two processes there is nothing to cancel; the session sees `stopped` when it goes on.
    if (s.inPool) pools.download.cancel(s.inPool);
  };

  const newItem = (listId: string, url: string, position: number): ListItemRow => ({
    id: crypto.randomUUID(), listId, url, position, name: null, avatar: null, banner: null, total: null, recorded: null, fresh: null, lastSyncedAt: null,
  });
  let lookups = 0;
  /** Prefetch pool id of the name lookup for the open window. */
  let lookup: string | null = null;
  const stopLookup = () => {
    const id = lookup;
    // Cleared first: cancelling a queued one settles it at once.
    lookup = null;
    if (id !== null) pools.prefetch.cancel(id);
  };
  const lookupName = (url: string, preset: Preset, paths: AppPaths) => {
    const id = `new-list:${++lookups}`;
    const stdout: string[] = [];
    lookup = id;
    pools.prefetch.enqueue({
      id,
      segments: buildArgs({ kind: 'playlist-info', url }, preset, argPaths(paths, listRoot(preset, get().settings))),
      onEvent: (ev) => {
        if (ev.type === 'line' && ev.stream === 'stdout') stdout.push(ev.text);
      },
      onSettled: (r) => {
        const from = get().newList;
        if (lookup !== id || !from) return;
        lookup = null;
        const info = r.kind === 'exit' && r.code === 0 ? readPlaylist(stdout.join('\n')) : null;
        set({ newList: { ...from, naming: false, draft: { ...from.draft, ...(info ? { name: freeName(info.name, names()) } : {}) } } });
      },
    });
  };
  const names = (except?: string) => Object.values(get().lists).filter((l) => l.id !== except).map((l) => l.name);

  return {
    lists: {},
    listOrder: [],
    currentListId: null,
    channels: {},
    channelIds: {},
    runs: {},
    newList: null,

    async loadLists() {
      try {
        const { lists, items } = await db.load();
        const channelIds: Record<string, string[]> = Object.fromEntries(lists.map((l) => [l.id, []]));
        for (const it of items) channelIds[it.listId]?.push(it.id);
        set({
          lists: Object.fromEntries(lists.map((l) => [l.id, l])),
          listOrder: lists.map((l) => l.id),
          currentListId: lists[0]?.id ?? null,
          channels: Object.fromEntries(items.map((it) => [it.id, it])),
          channelIds,
        });
      } catch (e) {
        toast(msg('toast.listsNotRead', { why: errText(e) }));
      }
    },

    closeLists() {
      closing = true;
    },

    selectList: (id) => set({ currentListId: get().lists[id] ? id : get().currentListId }),
    openNewList: (from) => set({ newList: from ?? { draft: {}, replaces: null } }),
    openListPages(urls) {
      const { newList, paths, settings } = get();
      if (newList || !paths) {
        toast(NEW_LIST_OPEN_TOAST);
        return false;
      }
      const preset = presetFor(get(), settings.queuePresetId);
      const naming = urls.length === 1;
      set({ newList: { draft: { presetId: preset.id, urls: urls.join('\n') }, replaces: null, naming } });
      if (naming) lookupName(urls[0], preset, paths);
      return true;
    },
    closeNewList() {
      stopLookup();
      set({ newList: null });
    },

    async createList(d) {
      const v = validateNewList(d, names(), listRoot(presetFor(get(), d.presetId), get().settings));
      if (v.problem) return v.problem;
      const l: ListRow = {
        id: `l-${crypto.randomUUID()}`, name: d.name.trim(), presetId: d.presetId, outputDir: v.dir, createdAt: Date.now(), redownloadNext: false, lastSyncedAt: null,
      };
      const items = v.urls.map((url, i) => newItem(l.id, url, i));
      try {
        await db.create(l, items);
      } catch (e) {
        return msg('toast.notSaved', { why: errText(e) });
      }
      const ids = items.map((i) => i.id);
      const replaces = get().newList?.replaces ?? null;
      stopLookup();
      set({
        lists: { ...get().lists, [l.id]: l },
        listOrder: [...get().listOrder, l.id],
        currentListId: l.id,
        channels: { ...get().channels, ...Object.fromEntries(items.map((i) => [i.id, i])) },
        channelIds: { ...get().channelIds, [l.id]: ids },
        newList: null,
      });
      if (replaces !== null) get().discard(replaces);
      get().setView('lists');
      toast(ids.length > 0 ? msg('toast.listCreatedChecking', { name: l.name, count: ids.length }) : msg('toast.listCreated', { name: l.name }));
      begin(ids, 'check');
      return null;
    },

    renameList(id, raw) {
      const problem = listNameProblem(raw, names(id));
      if (problem) return problem;
      if (raw.trim() !== get().lists[id]?.name) void patchList(id, { name: raw.trim() });
      return null;
    },

    setListDir(id, dir) {
      const l = get().lists[id];
      if (!l || l.outputDir === dir) return;
      // A running sync keeps writing to the old folder and cleans up when it ends.
      for (const c of get().channelIds[id] ?? []) if (!sessions.has(c)) void dropTemp(c, l.outputDir);
      void patchList(id, { outputDir: dir });
    },

    setListPreset: (id, presetId) => patchList(id, { presetId }),
    setRedownload: (id, on) => void patchList(id, { redownloadNext: on }),

    async deleteList(id) {
      const l = get().lists[id];
      if (!l) return;
      const ids = get().channelIds[id] ?? [];
      ids.forEach(stop);
      await Promise.all(ids.map((c) => sessions.get(c)?.done));
      if (closing || !get().lists[id]) return;
      try {
        await db.remove(id);
        await platform.archive.remove(id);
      } catch (e) {
        return toast(msg('toast.listNotDeleted', { why: errText(e) }));
      }
      const now = get();
      const dir = now.lists[id].outputDir;
      const gone = new Set(now.channelIds[id]);
      for (const c of gone) void dropTemp(c, dir);
      const listOrder = now.listOrder.filter((x) => x !== id);
      const without = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== id && !gone.has(k)));
      set({
        lists: without(now.lists),
        listOrder,
        channels: without(now.channels),
        channelIds: without(now.channelIds),
        runs: without(now.runs),
        currentListId: now.currentListId === id ? (listOrder[0] ?? null) : now.currentListId,
      } satisfies Partial<AppState>);
      toast(LIST_DELETED_TOAST);
    },

    addChannels(listId, text) {
      if (!get().lists[listId]) return 0;
      const { urls } = extractUrls(text);
      if (urls.length === 0) {
        toast(NO_URL_TOAST);
        return 0;
      }
      const ids = get().channelIds[listId] ?? [];
      const known = new Set(ids.map((c) => normalizeUrl(get().channels[c].url)));
      const last = Math.max(-1, ...ids.map((c) => get().channels[c].position));
      const items = urls.filter((u) => !known.has(normalizeUrl(u))).map((u, i) => newItem(listId, u, last + 1 + i));
      if (items.length === 0) {
        toast(CHANNEL_DUPLICATE_TOAST);
        return 0;
      }
      set({
        channels: { ...get().channels, ...Object.fromEntries(items.map((i) => [i.id, i])) },
        channelIds: { ...get().channelIds, [listId]: [...ids, ...items.map((i) => i.id)] },
      });
      // Before the check: its result updates these rows.
      void saved((async () => {
        for (const it of items) await db.addItem(it);
      })());
      toast(CHANNEL_ADDED_TOAST);
      begin(items.map((i) => i.id), 'check');
      return items.length;
    },

    removeChannel(id) {
      const c = get().channels[id];
      if (!c || isBusy(get().runs[id])) return;
      const { [id]: _c, ...channels } = get().channels;
      const { [id]: _r, ...runs } = get().runs;
      set({ channels, runs, channelIds: { ...get().channelIds, [c.listId]: get().channelIds[c.listId].filter((x) => x !== id) } });
      void saved(db.removeItem(id));
      const l = get().lists[c.listId];
      if (l) void dropTemp(id, l.outputDir);
    },

    checkChannels: (ids) => begin(ids, 'check'),
    syncChannels: (ids) => begin(ids, 'sync'),
    stopChannel: stop,
  };
};

function readFlat(stdout: string): FlatPlaylist | null {
  try {
    return parseFlatPlaylist(JSON.parse(stdout));
  } catch {
    return null;
  }
}
