import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react';
import { memo, type ReactNode, type Ref, useCallback, useEffect, useRef, useState } from 'react';
import { maskQuery } from '../../../core/args/display';
import { fmtSize } from '../../../core/fmt';
import { blocksOf, groupByDay, historyActions, presetLabel, timeLabel } from '../../../core/history';
import type { HistoryFilter, HistoryItem } from '../../../shared/history';
import { useActions, useApp } from '../../../store/context';
import type { HistoryCleanup } from '../../../store/slices/history';
import c from '../../components/Card.module.css';
import { ConfirmModal } from '../../components/ConfirmModal';
import { Button, Seg } from '../../components/controls';
import { Icon } from '../../components/Icon';
import l from '../../components/layout.module.css';
import { Menu, type MenuEntry } from '../../components/Menu';
import { SearchBox } from '../../components/SearchBox';
import { EASE } from '../../motion/easing';
import { Enter } from '../../motion/Enter';
import s from './HistoryPage.module.css';

const STATUS = [['all', '全部'], ['ok', '完成'], ['err', '失败']] as const;
const SOURCE = [['all', '全部来源'], ['manual', '手动'], ['list', '列表']] as const;
/** A row's height in HistoryPage.module.css. */
const ROW_PX = 50;
const unfiltered = (f: HistoryFilter) => f.status === 'all' && f.source === 'all' && f.q.trim() === '';

/** mock hybrid.html main#v-history */
export function HistoryPage() {
  const ready = useApp((a) => a.history !== null);
  const none = useApp((a) => a.historyCounts.all === 0);
  const { openHistory } = useActions();
  useEffect(() => void openHistory(), [openHistory]);
  if (!ready) return null;
  if (none) return <NoHistory />;
  return (
    <>
      <Enter i={0} className={s.bar}>
        <Bar />
      </Enter>
      <Rows />
    </>
  );
}

const Bar = () => (useApp((a) => a.historyPicked.size > 0) ? <PickBar /> : <FilterBar />);

/** mock round9 S1: takes the filters' place while rows are ticked. */
function PickBar() {
  const n = useApp((a) => a.historyPicked.size);
  const { all, matched } = useApp((a) => a.historyCounts);
  const busy = useApp((a) => a.historyRemoving);
  const { clearHistoryPicks, pickAllHistory, removePicked, stopRemoving } = useActions();
  const [asking, setAsking] = useState<'record' | 'file' | null>(null);
  const close = useCallback(() => setAsking(null), []);
  const idle = !asking && !busy;
  useEffect(() => {
    if (!idle) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearHistoryPicks();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [idle, clearHistoryPicks]);

  if (busy) {
    return (
      <>
        <i className={c.mini} />
        <b role="status">正在删除 {busy.done} / {busy.total}</b>
        <Button variant="soft" className={s.end} onClick={stopRemoving}>
          停止
        </Button>
      </>
    );
  }
  return (
    <>
      <button type="button" className={c.cb} aria-label="取消选择" title="取消选择" onClick={clearHistoryPicks}>
        <Icon name="x" />
      </button>
      <b role="status">已选 {n} 条</b>
      {n < matched && (
        <button type="button" className={`${l.link} ${s.all}`} onClick={() => void pickAllHistory()}>
          选中全部 {matched} 条
        </button>
      )}
      <Button variant="soft" className={s.end} onClick={() => (n >= all ? setAsking('record') : void removePicked('record'))}>
        删除记录
      </Button>
      <Button variant="danger" onClick={() => setAsking('file')}>
        删除记录和文件
      </Button>
      {asking === 'record' && <ClearAll n={n} onOk={() => void removePicked('record')} onClose={close} />}
      {asking === 'file' && (
        <ConfirmModal title={`删除 ${n} 条记录和它们的文件？`} sub="文件会移到回收站。列表里的视频不会因此重新下载" ok="删除" danger onOk={() => void removePicked('file')} onClose={close} />
      )}
    </>
  );
}

const ClearAll = ({ n, onOk, onClose }: { n: number; onOk(): void; onClose(): void }) => (
  <ConfirmModal title={`清空全部 ${n} 条记录？`} sub="下载好的文件不动。清空后再粘贴下载过的链接，不会再提示「下载过」" ok="清空" danger onOk={onOk} onClose={onClose} />
);

/** mock round9 C1. */
function Cleanup() {
  const { countCleanup, cleanHistory } = useActions();
  const [open, setOpen] = useState<{ at: HTMLElement; n: HistoryCleanup } | null>(null);
  const [asking, setAsking] = useState<number | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const toggle = async (at: HTMLElement) => {
    if (open) return close();
    const n = await countCleanup();
    if (n) setOpen({ at, n });
  };
  const entries = ({ failed, old, all }: HistoryCleanup): MenuEntry[] => [
    ...(failed > 0 ? [{ label: `清掉失败的 ${failed} 条`, sub: '没下完的文件一起清掉', onSelect: () => void cleanHistory('failed') }] : []),
    ...(old > 0 ? [{ label: `清掉 30 天以前的 ${old} 条`, sub: '下载好的文件不动', onSelect: () => void cleanHistory('old') }] : []),
    ...(failed + old > 0 ? ['sep' as const] : []),
    { label: `清空全部 ${all} 条记录…`, sub: '下载好的文件不动', danger: true, onSelect: () => setAsking(all) },
  ];
  return (
    <>
      <Button variant="soft" aria-haspopup="menu" aria-expanded={open !== null} onClick={(e) => void toggle(e.currentTarget)}>
        清理…
      </Button>
      {open && <Menu label="清理历史" anchor={open.at} entries={entries(open.n)} onClose={close} />}
      {asking !== null && <ClearAll n={asking} onOk={() => void cleanHistory('all')} onClose={() => setAsking(null)} />}
    </>
  );
}

function FilterBar() {
  const f = useApp((a) => a.historyFilter);
  const { all, matched } = useApp((a) => a.historyCounts);
  const { setHistoryFilter } = useActions();
  return (
    <>
      <SearchBox label="搜索历史" placeholder="搜索标题或上传者" value={f.q} onChange={(q) => void setHistoryFilter({ q })} />
      <Seg label="结果" value={f.status} options={STATUS} onChange={(status) => void setHistoryFilter({ status })} />
      <Seg label="来源" value={f.source} options={SOURCE} onChange={(source) => void setHistoryFilter({ source })} />
      <span className={s.count}>{matched === all ? `共 ${all} 条` : `${matched} / ${all} 条`}</span>
      <Cleanup />
    </>
  );
}

/** Like the empty queue (E1). */
const NoHistory = () => (
  <div className={l.qempty}>
    <div className={l.ic}>
      <Icon name="clock" />
    </div>
    <b>还没有下载记录</b>
    <div>
      下载完成或者失败的视频都会记在这里
      <br />
      可以打开文件、重试，或者连文件一起删掉
    </div>
  </div>
);

function Rows() {
  const items = useApp((a) => a.history)!;
  const more = useApp((a) => a.historyMore);
  const shown = useApp((a) => a.historyShown);
  const epoch = useApp((a) => a.historyEpoch);
  const picking = useApp((a) => a.historyPicked.size > 0);
  const { pickHistory } = useActions();
  const box = useRef<HTMLDivElement>(null);
  // Midnight, not the current time: it is a prop of every memoized row.
  const now = new Date().setHours(0, 0, 0, 0);
  const groups = groupByDay(items, now, more);
  return (
    <div
      ref={box}
      className={picking ? `${l.scroll} ${s.picking}` : l.scroll}
      onClick={(e) => {
        const at = e.target as HTMLElement;
        const row = at.closest<HTMLElement>('[data-history]');
        // Once one is ticked, a click anywhere on a row ticks it.
        if (row && (picking || at.closest('[role="checkbox"]'))) pickHistory(Number(row.dataset.history), e.shiftKey);
      }}
    >
      {/* Keyed: another filter's rows, or what a bulk delete left, replace these at once instead of sliding one by one. */}
      <Enter i={1} key={`${epoch}:${JSON.stringify(shown)}`}>
        {items.length === 0 && !more && <div className={s.none}>{unfiltered(shown) ? '还没有下载记录' : '没有匹配的记录'}</div>}
        <AnimatePresence initial={false}>
          {groups.map((g) => (
            <Leaving key={g.day}>
              <div className={`${l.sec} ${s.sec}`}>
                {g.day}
                {g.count !== null && <small>{g.count}</small>}
              </div>
              <div className={`glass ${s.list}`} role="list" aria-label={g.day}>
                {blocksOf(g.items).map((b) => (
                  <div key={b.key} role="presentation" className={s.block} style={{ containIntrinsicHeight: `auto ${b.items.length * ROW_PX}px` }}>
                    {/* presenceAffectsLayout would render every row again on each page load. */}
                    <AnimatePresence initial={false} presenceAffectsLayout={false}>
                      {b.items.map((h) => (
                        <LeavingRow key={h.id} h={h} now={now} />
                      ))}
                    </AnimatePresence>
                  </div>
                ))}
              </div>
            </Leaving>
          ))}
        </AnimatePresence>
        {more && <LoadMore root={box} after={items.length} />}
      </Enter>
    </div>
  );
}

/** Slides out, then closes the gap it leaves (style.md §5). */
function Leaving({ children, slide, role, ref }: { children: ReactNode; slide?: boolean; role?: string; ref?: Ref<HTMLDivElement> }) {
  const present = useIsPresent();
  const reduce = useReducedMotion();
  const gap = { duration: reduce ? 0 : 0.24, delay: reduce ? 0.15 : 0.14, ease: EASE.std };
  return (
    <motion.div
      ref={ref}
      role={role}
      inert={!present}
      style={present ? undefined : { overflow: 'hidden' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, height: 0, ...(slide && !reduce ? { x: 40 } : {}), transition: { duration: 0.18, ease: EASE.in, height: gap } }}
      transition={{ duration: 0.2 }}
    >
      {children}
    </motion.div>
  );
}

const LeavingRow = memo(({ h, now }: { h: HistoryItem; now: number }) => (
  <Leaving role="listitem" slide>
    <Row h={h} now={now} />
  </Leaving>
));

function LoadMore({ root, after }: { root: { current: HTMLDivElement | null }; after: number }) {
  const el = useRef<HTMLDivElement>(null);
  const { loadMoreHistory } = useActions();
  // Set up again after each page: one short enough to leave this in view would not trigger it a second time.
  useEffect(() => {
    if (!el.current) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && void loadMoreHistory(), { root: root.current, rootMargin: '400px' });
    io.observe(el.current);
    return () => io.disconnect();
  }, [root, after, loadMoreHistory]);
  return (
    <div ref={el} className={s.more}>
      <i className={c.mini} />
      正在读取更早的记录
    </div>
  );
}

function Row({ h, now }: { h: HistoryItem; now: number }) {
  const listName = useApp((a) => (h.listId === null ? null : (a.lists[h.listId]?.name ?? null)));
  const label = useApp((a) => presetLabel(h, a.myPresets));
  const picked = useApp((a) => a.historyPicked.has(h.id));
  const { openHistoryFile, retryHistory } = useActions();
  const [at, setAt] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAt(null), []);
  const ok = h.status === 'done';
  const can = historyActions(h, listName !== null);
  const source = h.listId === null ? '手动' : listName === null ? '已删除的列表' : `列表：${listName}`;
  const sub = ok ? [h.uploader, source].filter(Boolean).join(' · ') : (h.error ?? '没有下载完');
  return (
    <div className={at || picked ? `${s.row} ${s.menu}` : s.row} data-history={h.id} data-status={h.status}>
      <div className={s.pick}>
        <Thumb h={h} />
        {/* Its click is handled in Rows. */}
        <button type="button" role="checkbox" aria-checked={picked} aria-label={`选择 ${h.title ?? h.url}`} className={s.ck}>
          <i>
            <Icon name="check" />
          </i>
        </button>
      </div>
      <div className={s.main}>
        {h.title ? (
          <div className={c.t} title={h.title}>{h.title}</div>
        ) : (
          <div className={`${c.t} ${c.url}`} title={h.url}>{maskQuery(h.url)}</div>
        )}
        <div className={ok ? c.sub : `${c.sub} ${s.err}`} title={sub}>{sub}</div>
      </div>
      <div className={s.meta}>
        <span className={s.chip} title={label}>{label}</span>
        <span className={s.size}>{ok && h.sizeBytes !== null ? fmtSize(h.sizeBytes) : '—'}</span>
        <time className={s.time} dateTime={new Date(h.finishedAt).toISOString()} title={new Date(h.finishedAt).toLocaleString()}>
          {timeLabel(h.finishedAt, now)}
        </time>
      </div>
      <span className={ok ? `${s.st} ${s.ok}` : `${s.st} ${s.err}`} role="img" aria-label={ok ? '完成' : '失败'}>
        <Icon name={ok ? 'check' : 'x'} />
      </span>
      <div className={s.act}>
        {can.has('open') && (
          <Button variant="soft" onClick={() => openHistoryFile(h.id)}>
            <Icon name="play" />
            打开
          </Button>
        )}
        {can.has('retry') && (
          <Button variant="soft" onClick={() => void retryHistory(h.id)}>
            <Icon name="retry" />
            重试
          </Button>
        )}
        <button type="button" className={c.cb} aria-label="更多" title="更多" aria-haspopup="menu" aria-expanded={at !== null} onClick={(e) => setAt(at ? null : e.currentTarget)}>
          <Icon name="more" />
        </button>
      </div>
      {at && <RowMenu h={h} can={can} listName={listName} anchor={at} onClose={close} />}
    </div>
  );
}

function RowMenu({ h, can, listName, anchor, onClose }: { h: HistoryItem; can: ReturnType<typeof historyActions>; listName: string | null; anchor: HTMLElement; onClose(): void }) {
  const { revealHistoryFile, removeHistory, showToast } = useActions();
  const copy = () => {
    navigator.clipboard.writeText(h.url).then(
      () => showToast('链接已复制'),
      (e: unknown) => showToast(`没能复制：${e instanceof Error ? e.message : String(e)}`),
    );
  };
  const entries: MenuEntry[] = [
    ...(can.has('reveal') ? [{ label: '打开所在文件夹', onSelect: () => revealHistoryFile(h.id) }] : []),
    { label: '复制链接', onSelect: copy },
    'sep',
    { label: '删除记录', sub: h.status !== 'done' ? (h.listId === null ? '没下完的文件一起清掉' : '只删这条记录') : listName === null ? '文件不动' : '文件和 archive 都不动', onSelect: () => void removeHistory(h.id, 'record') },
    ...(can.has('remove-file') ? [{ label: '删除记录和文件', sub: '文件移到回收站', danger: true, onSelect: () => void removeHistory(h.id, 'file') }] : []),
    ...(can.has('remove-resync')
      ? [{ label: '删除记录和文件，下次同步重新下载', sub: `文件移到回收站，「${listName}」会再下一次`, danger: true, onSelect: () => void removeHistory(h.id, 'resync') }]
      : []),
  ];
  return <Menu label="这条记录的操作" anchor={anchor} entries={entries} onClose={onClose} />;
}

/** Sites expire cover links, so one that no longer loads falls back to the icon. */
function Thumb({ h }: { h: HistoryItem }) {
  const [broken, setBroken] = useState(false);
  const ok = h.status === 'done';
  return (
    <div className={ok ? s.thumb : `${s.thumb} ${s.err}`}>
      {ok && h.thumbnail && !broken ? (
        <img src={h.thumbnail} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <Icon name={!ok ? 'alert' : h.kind === 'music' ? 'music' : 'film'} />
      )}
    </div>
  );
}
