import { onlyChannelLink, trashProblem } from '../../core/history';
import { aggregateList, archiveKey } from '../../core/listSync';
import type { ListRow } from '../../platform/types';
import type { HistoryFilter, HistoryItem } from '../../shared/history';
import { type Msg, msg } from '../../shared/msg';
import { errText, type Slice } from '../types';

export const HISTORY_PAGE = 100;
export const RETRIED_TOAST = msg('toast.retried');
export const CHANNEL_ONLY_TOAST = msg('toast.channelOnly');

/** `file` also moves the file to the Recycle Bin; `resync` on top of that forgets the video in the list's archive. */
export type HistoryRemoval = 'record' | 'file' | 'resync';

const OLD_DAYS = 30;
/** What the cleanup menu offers, with how many rows each covers. The page's filter does not apply. */
export interface HistoryCleanup {
  failed: number;
  old: number;
  all: number;
}

export interface HistorySlice {
  historyFilter: HistoryFilter;
  /** The filter `history` was read with; `historyFilter` may already be ahead of it. */
  historyShown: HistoryFilter;
  /** Newest first; null until the page was first opened. */
  history: HistoryItem[] | null;
  /** Older rows match the filter but are not loaded yet. */
  historyMore: boolean;
  historyCounts: { all: number; matched: number };
  /** Ticked rows, which may include ones not loaded yet (round9 S1). */
  historyPicked: ReadonlySet<number>;
  /** While files are being moved one by one. */
  historyRemoving: { done: number; total: number } | null;
  /** Goes up when many rows leave at once, so the page replaces them instead of sliding each one out. */
  historyEpoch: number;  openHistory(): Promise<void>;
  setHistoryFilter(p: Partial<HistoryFilter>): Promise<void>;
  loadMoreHistory(): Promise<void>;
  /** Something wrote to the table: reads again if the page is open. */
  historyChanged(): void;
  /** File, then archive line, then row, so a failure half way keeps the row and can be tried again. */
  removeHistory(id: number, how: HistoryRemoval): Promise<void>;
  /** Ticks or unticks a row. `range` ticks everything from the last one clicked. */
  pickHistory(id: number, range?: boolean): void;
  /** Every row the filter matches, loaded or not. */
  pickAllHistory(): Promise<void>;
  clearHistoryPicks(): void;
  /** Rows whose file could not be moved stay, still ticked. */
  removePicked(how: 'record' | 'file'): Promise<void>;
  /** After the file in hand; what is left stays ticked. */
  stopRemoving(): void;
  countCleanup(): Promise<HistoryCleanup | null>;
  /** Records only; files stay. */
  cleanHistory(what: keyof HistoryCleanup): Promise<void>;
  retryHistory(id: number): Promise<void>;
  openHistoryFile(id: number): void;
  revealHistoryFile(id: number): void;
}

const ALL: HistoryFilter = { status: 'all', source: 'all', q: '' };

export const createHistorySlice: Slice<HistorySlice> = (set, get, { platform }) => {
  const db = platform.db.history;
  const toast = (m: Msg) => get().showToast(m);
  const notRead = (e: unknown) => toast(msg('toast.historyNotRead', { why: errText(e) }));
  /** Only the answer to the latest read is shown. */
  let turn = 0;
  let loadingMore = false;
  const removing = new Set<number>();
  let lastPicked: number | null = null;
  let stopping = false;

  const read = async (limit: number) => {
    const mine = ++turn;
    const f = get().historyFilter;
    try {
      const [rows, matched, all] = await Promise.all([db.page(f, null, limit), db.count(f), db.count(ALL)]);
      if (mine === turn) set({ history: rows, historyShown: f, historyMore: matched > rows.length, historyCounts: { all, matched } });
    } catch (e) {
      if (mine === turn) notRead(e);
    }
  };
  const find = (id: number) => get().history?.find((h) => h.id === id);
  const listOf = (h: HistoryItem): ListRow | null => (h.listId === null ? null : (get().lists[h.listId] ?? null));
  const busy = (l: ListRow) => aggregateList(get().channelIds[l.id] ?? [], get().runs).busy;

  /** What happened to the file once the row may go; null keeps the row. */
  const removeFiles = async (h: HistoryItem, l: ListRow | null, how: HistoryRemoval): Promise<Msg | null> => {
    let file = msg('toast.fileGone');
    if (how !== 'record' && h.filePath) {
      try {
        if (await platform.shell.trash(h.filePath)) file = msg('toast.fileTrashed');
      } catch (e) {
        toast(msg('toast.notRemoved', { why: trashProblem(errText(e)) }));
        return null;
      }
    }
    if (how !== 'resync' || !l || !h.extractor || !h.videoId) return file;
    // A sync may have started while Windows was asking about the file.
    if (busy(l)) {
      toast(msg('toast.listStartedSyncing', { file, list: l.name }));
      return null;
    }
    try {
      await platform.archive.removeLines(l.id, [archiveKey(h.extractor, h.videoId)]);
    } catch (e) {
      toast(msg('toast.archiveNotRemoved', { file, why: errText(e) }));
      return null;
    }
    return file;
  };

  const cleanupFilter = (what: keyof HistoryCleanup): HistoryFilter =>
    what === 'failed' ? { ...ALL, status: 'err' } : what === 'old' ? { ...ALL, before: Date.now() - OLD_DAYS * 86_400_000 } : ALL;

  const removeRows = async (ids: number[], how: 'record' | 'file') => {
    if (get().historyRemoving || ids.length === 0) return;
    stopping = false;
    set({ historyRemoving: { done: 0, total: ids.length } });
    let removed = 0;
    let trashed = 0;
    let problem: Msg | null = null;
    let left: number[] = [];
    try {
      const rows = await db.rows(ids);
      const withFile = how === 'file' ? rows.filter((h) => h.status === 'done' && h.filePath) : [];
      const plain = rows.filter((h) => !withFile.includes(h));
      left = withFile.map((h) => h.id);
      await db.removeMany(plain.map((h) => h.id));
      removed = plain.length;
      for (const h of plain) get().dropJobTemp(h.job);
      for (const [i, h] of withFile.entries()) {
        if (stopping) break;
        set({ historyRemoving: { done: plain.length + i, total: rows.length } });
        try {
          // The row goes right after its file, so quitting half way leaves no row without one.
          if (await platform.shell.trash(h.filePath!)) trashed++;
          await db.remove(h.id);
          removed++;
          left = left.filter((id) => id !== h.id);
        } catch (e) {
          problem ??= trashProblem(errText(e));
        }
      }
    } catch (e) {
      problem = errText(e);
      if (removed === 0) left = ids;
    }
    lastPicked = null;
    set({ historyRemoving: null, historyPicked: new Set(left), historyEpoch: get().historyEpoch + (removed > 0 ? 1 : 0) });
    const files = how === 'record' ? msg('toast.filesUntouched') : msg('toast.filesTrashed', { count: trashed });
    const rest = problem ? msg('toast.restProblem', { count: left.length, why: problem }) : msg('toast.restStopped', { count: left.length });
    if (removed === 0) toast(msg('toast.cannotRemove', { why: problem ?? msg('toast.recordsGone') }));
    else toast(left.length === 0 ? msg('toast.removedMany', { count: removed, files }) : msg('toast.removedSome', { count: removed, files, rest }));
    await read(Math.max(HISTORY_PAGE, get().history?.length ?? 0));
  };

  return {
    historyPicked: new Set<number>(),
    historyRemoving: null,
    historyEpoch: 0,
    historyFilter: ALL,
    historyShown: ALL,
    history: null,
    historyMore: false,
    historyCounts: { all: 0, matched: 0 },

    openHistory() {
      if (!get().historyRemoving) get().clearHistoryPicks();
      return read(HISTORY_PAGE);
    },

    pickHistory(id, range) {
      if (get().historyRemoving) return;
      const next = new Set(get().historyPicked);
      const rows = get().history ?? [];
      const from = range ? rows.findIndex((h) => h.id === lastPicked) : -1;
      const to = rows.findIndex((h) => h.id === id);
      if (from >= 0 && to >= 0) for (const h of rows.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(h.id);
      else if (!next.delete(id)) next.add(id);
      lastPicked = id;
      set({ historyPicked: next });
    },

    async pickAllHistory() {
      try {
        const ids = await db.ids(get().historyShown);
        // Left the selection or started deleting while it was read.
        if (get().historyPicked.size > 0 && !get().historyRemoving) set({ historyPicked: new Set(ids) });
      } catch (e) {
        notRead(e);
      }
    },

    clearHistoryPicks() {
      lastPicked = null;
      if (get().historyPicked.size > 0) set({ historyPicked: new Set() });
    },

    removePicked: (how) => removeRows([...get().historyPicked], how),

    stopRemoving() {
      stopping = true;
    },

    async countCleanup() {
      try {
        const [failed, old, all] = await Promise.all((['failed', 'old', 'all'] as const).map((w) => db.count(cleanupFilter(w))));
        return { failed, old, all };
      } catch (e) {
        notRead(e);
        return null;
      }
    },

    async cleanHistory(what) {
      try {
        await removeRows(await db.ids(cleanupFilter(what)), 'record');
      } catch (e) {
        notRead(e);
      }
    },

    setHistoryFilter(p) {
      set({ historyFilter: { ...get().historyFilter, ...p } });
      return read(HISTORY_PAGE);
    },

    async loadMoreHistory() {
      const { history, historyMore, historyFilter } = get();
      if (!history || !historyMore || loadingMore) return;
      loadingMore = true;
      const mine = turn;
      try {
        const rows = await db.page(historyFilter, history[history.length - 1] ?? null, HISTORY_PAGE);
        // A read since then replaced the rows these follow.
        if (mine === turn) set({ history: [...(get().history ?? []), ...rows], historyMore: rows.length === HISTORY_PAGE });
      } catch (e) {
        notRead(e);
      } finally {
        loadingMore = false;
      }
    },

    historyChanged() {
      if (get().view === 'history') void read(Math.max(HISTORY_PAGE, get().history?.length ?? 0));
    },

    async removeHistory(id, how) {
      const h = find(id);
      if (!h || removing.has(id) || get().historyRemoving) return;
      const l = listOf(h);
      if (how === 'resync' && l && busy(l)) return toast(msg('toast.busyRemove', { list: l.name }));
      removing.add(id);
      let file: Msg | null;
      let job: string | null = null;
      try {
        file = await removeFiles(h, l, how);
        if (file === null) return;
        if (h.status !== 'done') job = await db.jobOf(id);
        await db.remove(id);
      } catch (e) {
        return toast(msg('toast.recordNotRemoved', { why: errText(e) }));
      } finally {
        removing.delete(id);
      }
      const { all, matched } = get().historyCounts;
      set({ history: (get().history ?? []).filter((x) => x.id !== id), historyCounts: { all: all - 1, matched: matched - 1 } });
      // Fetched before this row left, a page still on its way would bring it back.
      get().historyChanged();
      if (how === 'record' && h.status !== 'done') toast(msg(get().dropJobTemp(job) ? 'toast.removedWithTemp' : 'toast.removed'));
      else if (how === 'record') toast(msg(h.listId === null ? 'toast.removedFileStays' : 'toast.removedArchiveStays'));
      else toast(how === 'resync' && l ? msg('toast.removedResync', { list: l.name }) : msg('toast.removedFile', { file }));
    },

    async retryHistory(id) {
      const h = find(id);
      if (!h || h.status === 'done' || removing.has(id)) return;
      const l = listOf(h);
      const urls = l && (get().channelIds[l.id] ?? []).map((c) => get().channels[c].url);
      if (onlyChannelLink(h, urls)) return toast(CHANNEL_ONLY_TOAST);
      if (l && busy(l)) return toast(msg('toast.busyRetry', { list: l.name }));
      let job: string | null = null;
      try {
        job = await db.jobOf(id);
      } catch (e) {
        return notRead(e);
      }
      if (get().retryFromHistory(h, job, l)) toast(RETRIED_TOAST);
    },

    openHistoryFile(id) {
      const file = find(id)?.filePath;
      if (file) platform.shell.openPath(file).catch((e) => toast(msg('toast.historyFileNotOpened', { why: errText(e) })));
    },

    revealHistoryFile(id) {
      const file = find(id)?.filePath;
      if (file) platform.shell.revealInFolder(file).catch((e) => toast(msg('toast.historyFolderNotOpened', { why: errText(e) })));
    },
  };
};
