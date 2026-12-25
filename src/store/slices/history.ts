import { onlyChannelLink } from '../../core/history';
import { aggregateList, archiveKey } from '../../core/listSync';
import type { ListRow } from '../../platform/types';
import type { HistoryFilter, HistoryItem } from '../../shared/history';
import { errText, type Slice } from '../types';

export const HISTORY_PAGE = 100;
export const RETRIED_TOAST = '已重新加入下载队列';
export const CHANNEL_ONLY_TOAST = '这条记录没有单个视频的链接，重新同步列表会再试它';

/** `file` also moves the file to the Recycle Bin; `resync` on top of that forgets the video in the list's archive. */
export type HistoryRemoval = 'record' | 'file' | 'resync';

export interface HistorySlice {
  historyFilter: HistoryFilter;
  /** The filter `history` was read with; `historyFilter` may already be ahead of it. */
  historyShown: HistoryFilter;
  /** Newest first; null until the page was first opened. */
  history: HistoryItem[] | null;
  /** Older rows match the filter but are not loaded yet. */
  historyMore: boolean;
  historyCounts: { all: number; matched: number };
  openHistory(): Promise<void>;
  setHistoryFilter(p: Partial<HistoryFilter>): Promise<void>;
  loadMoreHistory(): Promise<void>;
  /** Something wrote to the table: reads again if the page is open. */
  historyChanged(): void;
  /** File, then archive line, then row, so a failure half way keeps the row and can be tried again. */
  removeHistory(id: number, how: HistoryRemoval): Promise<void>;
  retryHistory(id: number): Promise<void>;
  openHistoryFile(id: number): void;
  revealHistoryFile(id: number): void;
}

const ALL: HistoryFilter = { status: 'all', source: 'all', q: '' };

export const createHistorySlice: Slice<HistorySlice> = (set, get, { platform }) => {
  const db = platform.db.history;
  const toast = (s: string) => get().showToast(s);
  /** Only the answer to the latest read is shown. */
  let turn = 0;
  let loadingMore = false;
  const removing = new Set<number>();

  const read = async (limit: number) => {
    const mine = ++turn;
    const f = get().historyFilter;
    try {
      const [rows, matched, all] = await Promise.all([db.page(f, null, limit), db.count(f), db.count(ALL)]);
      if (mine === turn) set({ history: rows, historyShown: f, historyMore: matched > rows.length, historyCounts: { all, matched } });
    } catch (e) {
      if (mine === turn) toast(`没能读取历史：${errText(e)}`);
    }
  };
  const find = (id: number) => get().history?.find((h) => h.id === id);
  const listOf = (h: HistoryItem): ListRow | null => (h.listId === null ? null : (get().lists[h.listId] ?? null));
  const busy = (l: ListRow) => aggregateList(get().channelIds[l.id] ?? [], get().runs).busy;

  /** What happened to the file once the row may go; null keeps the row. */
  const removeFiles = async (h: HistoryItem, l: ListRow | null, how: HistoryRemoval): Promise<string | null> => {
    let file = '文件之前就不在了';
    if (how !== 'record' && h.filePath) {
      try {
        if (await platform.shell.trash(h.filePath)) file = '文件已移到回收站';
      } catch (e) {
        toast(`没有删除：${errText(e)}`);
        return null;
      }
    }
    if (how !== 'resync' || !l || !h.extractor || !h.videoId) return file;
    // A sync may have started while Windows was asking about the file.
    if (busy(l)) {
      toast(`${file}，但「${l.name}」开始同步了。停下来以后再删一次`);
      return null;
    }
    try {
      await platform.archive.removeLines(l.id, [archiveKey(h.extractor, h.videoId)]);
    } catch (e) {
      toast(`${file}，但没能从 archive 移除：${errText(e)}`);
      return null;
    }
    return file;
  };

  return {
    historyFilter: ALL,
    historyShown: ALL,
    history: null,
    historyMore: false,
    historyCounts: { all: 0, matched: 0 },

    openHistory: () => read(HISTORY_PAGE),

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
        toast(`没能读取历史：${errText(e)}`);
      } finally {
        loadingMore = false;
      }
    },

    historyChanged() {
      if (get().view === 'history') void read(Math.max(HISTORY_PAGE, get().history?.length ?? 0));
    },

    async removeHistory(id, how) {
      const h = find(id);
      if (!h || removing.has(id)) return;
      const l = listOf(h);
      if (how === 'resync' && l && busy(l)) return toast(`「${l.name}」正在同步，先停下来再删`);
      removing.add(id);
      let file: string | null;
      let job: string | null = null;
      try {
        file = await removeFiles(h, l, how);
        if (file === null) return;
        if (h.status !== 'done') job = await db.jobOf(id);
        await db.remove(id);
      } catch (e) {
        return toast(`没能删除记录：${errText(e)}`);
      } finally {
        removing.delete(id);
      }
      const { all, matched } = get().historyCounts;
      set({ history: (get().history ?? []).filter((x) => x.id !== id), historyCounts: { all: all - 1, matched: matched - 1 } });
      // Fetched before this row left, a page still on its way would bring it back.
      get().historyChanged();
      if (how === 'record' && h.status !== 'done') toast(get().dropJobTemp(job) ? '已删除记录和没下完的文件' : '已删除记录');
      else if (how === 'record') toast(h.listId === null ? '已删除记录，文件没有动' : '已删除记录，文件和 archive 都没动');
      else toast(how === 'resync' && l ? `已删除，下次同步「${l.name}」会重新下载它` : `已删除记录，${file}`);
    },

    async retryHistory(id) {
      const h = find(id);
      if (!h || h.status === 'done' || removing.has(id)) return;
      const l = listOf(h);
      const urls = l && (get().channelIds[l.id] ?? []).map((c) => get().channels[c].url);
      if (onlyChannelLink(h, urls)) return toast(CHANNEL_ONLY_TOAST);
      if (l && busy(l)) return toast(`「${l.name}」正在同步，先停下来再重试`);
      let job: string | null = null;
      try {
        job = await db.jobOf(id);
      } catch (e) {
        return toast(`没能读取历史：${errText(e)}`);
      }
      if (get().retryFromHistory(h, job, l)) toast(RETRIED_TOAST);
    },

    openHistoryFile(id) {
      const file = find(id)?.filePath;
      if (file) platform.shell.openPath(file).catch((e) => toast(`没能打开，文件可能已经移走或删除：${errText(e)}`));
    },

    revealHistoryFile(id) {
      const file = find(id)?.filePath;
      if (file) platform.shell.revealInFolder(file).catch((e) => toast(`没能打开文件夹，文件可能已经移走或删除：${errText(e)}`));
    },
  };
};
