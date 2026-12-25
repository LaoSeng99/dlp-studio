import { memo, type ReactNode, useCallback, useRef, useState } from 'react';
import { type ChannelRun, channelLabel, isBusy, type SyncResult } from '../../../core/listSync';
import { useActions, useApp, useProgress } from '../../../store/context';
import { channelProgressId, type ListItemRow } from '../../../store/slices/lists';
import { Ago } from '../../components/Ago';
import c from '../../components/Card.module.css';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Menu } from '../../components/Menu';
import s from './ChannelCard.module.css';

const bareUrl = (url: string) => url.replace(/^https?:\/\//i, '');

/** mock `chCard`. `runs` only changes between videos; the percent lives in the Bar leaf. */
export const ChannelCard = memo(function ChannelCard({ id }: { id: string }) {
  const live = useApp((a) => a.channels[id]);
  const run = useApp((a) => a.runs[id]);
  // A removed channel is gone from the store before its exit animation ends; keep showing it.
  const last = useRef(live);
  if (live) last.current = live;
  const ch = live ?? last.current;
  if (!ch) return null;
  const busy = isBusy(run);
  const redownload = busy && !!run?.redownload;
  return (
    <article className={`glass ${c.card} ${run?.phase === 'error' ? c.errc : ''}`} data-id={id} data-phase={run?.phase ?? 'idle'}>
      <div className={s.banner}>
        {ch.banner && <img src={ch.banner} alt="" />}
        <div className={s.av}>{ch.avatar ? <img src={ch.avatar} alt="" /> : <Icon name="film" />}</div>
      </div>
      <div className={`${c.info} ${s.info}`}>
        <div>
          <div className={`${c.t} ${s.name}`} title={ch.name ?? undefined}>
            {ch.name ?? channelLabel(ch.url)}
          </div>
          <div className={`${c.sub} ${s.url}`} title={ch.url}>
            {bareUrl(ch.url)}
          </div>
        </div>
        <div className={s.stats}>
          <Stat n={ch.total} label="频道共有" />
          <Stat n={ch.recorded} label="已下载" title="archive 里记录的数量" />
          <Stat n={run?.phase === 'list' ? '…' : redownload ? ch.total : ch.fresh} label={redownload ? '这次要下载' : '新视频'} hot />
        </div>
        <Status ch={ch} run={run} />
        <div className={c.foot}>
          <Foot ch={ch} run={run} />
          {!busy && <More ch={ch} />}
        </div>
      </div>
    </article>
  );
});

function Stat({ n, label, title, hot }: { n: number | string | null; label: string; title?: string; hot?: boolean }) {
  return (
    <div className={hot ? `${s.stat} ${s.new}` : s.stat} title={n === null ? '这个网站的列表里没有视频 id，或者还没检查过，数不出来' : title}>
      <b>{n ?? '—'}</b>
      <span>{label}</span>
    </div>
  );
}

const summary = (r: SyncResult): string =>
  [
    r.added > 0 && `新增 ${r.added} 个`,
    r.failed > 0 && `失败 ${r.failed} 个`,
    r.skipped > 0 && `跳过 ${r.skipped} 个已下载`,
    r.live > 0 && `跳过 ${r.live} 个直播`,
  ].filter(Boolean).join(' · ');

function Status({ ch, run }: { ch: ListItemRow; run: ChannelRun | undefined }) {
  const limit = useApp((a) => a.settings.downloadLimit);
  const line = (body: ReactNode, tone = '') => <div className={`${s.st} ${tone}`}>{body}</div>;
  const nothing = line(<><Icon name="check" /><span>没有新视频</span></>, s.ok);
  switch (run?.phase) {
    case 'wait':
      return (
        <>
          <Bar id={ch.id} i={run.i} n={run.n} />
          {line(<><Icon name="clock" /><span>等待空位（和下载共用 {limit} 个名额）</span></>)}
        </>
      );
    case 'list':
      return (
        <>
          <div className={`${s.bar} ${s.ind}`}>
            <i />
          </div>
          {line(<><i className={c.mini} /><span>正在列出频道里的视频…</span></>)}
        </>
      );
    case 'dl':
      return (
        <>
          <Bar id={ch.id} i={run.i} n={run.n} />
          {line(<><span>第 {Math.min(run.i + 1, run.n)}/{run.n} 个</span><b title={run.current ?? undefined}>{run.current}</b></>)}
        </>
      );
    case 'done': {
      const r = run.result;
      if (r.added + r.failed === 0) return nothing;
      const text = summary(r);
      return line(<><Icon name={r.failed > 0 ? 'warn' : 'check'} /><span title={text}>{text}</span></>, r.failed > 0 ? s.warn : s.ok);
    }
    case 'checked':
      if (ch.fresh === 0) return nothing;
      return line(ch.fresh === null ? <span>共 {ch.total} 个，同步时才知道哪些是新的</span> : <span>发现 <b>{ch.fresh}</b> 个新视频，还没下载</span>);
    case 'error':
      return line(<span title={run.error ?? undefined}>{run.error}</span>, s.err);
    default:
      return line(<span>上次同步 <Ago at={ch.lastSyncedAt} /></span>);
  }
}

/** Never steps back inside one video: its audio starts from 0% again after the picture. */
function Bar({ id, i, n }: { id: string; i: number; n: number }) {
  const pct = useProgress((p) => p.byId[channelProgressId(id)]?.percent ?? 0);
  const top = useRef({ i, pct: 0 });
  top.current = { i, pct: top.current.i === i ? Math.max(top.current.pct, pct) : pct };
  const done = n === 0 ? 0 : Math.min(1, (i + top.current.pct / 100) / n);
  return (
    <div className={s.bar} role="progressbar" aria-label="同步进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
      <i style={{ width: `${(done * 100).toFixed(1)}%` }} />
    </div>
  );
}

function Foot({ ch, run }: { ch: ListItemRow; run: ChannelRun | undefined }) {
  const { checkChannels, syncChannels, stopChannel } = useActions();
  const sync = () => syncChannels([ch.id]);
  if (isBusy(run)) {
    return (
      <>
        {run?.phase === 'dl' && <span>{run.redownload ? '重新下载，不查 archive' : '只下 archive 里没有的'}</span>}
        <span className={c.sp} />
        <button type="button" className={c.cb} aria-label="停止" title="停止" onClick={() => stopChannel(ch.id)}>
          <Icon name="x" />
        </button>
      </>
    );
  }
  switch (run?.phase) {
    case 'done':
      return (
        <>
          <span>{run.result.failed > 0 ? '失败的下次同步再试' : <Ago at={ch.lastSyncedAt} />}</span>
          <span className={c.sp} />
          <Button variant="soft" onClick={sync}>
            再同步
          </Button>
        </>
      );
    case 'checked':
      return (
        <>
          <span>已检查</span>
          <span className={c.sp} />
          <Button onClick={sync}>同步</Button>
        </>
      );
    case 'error':
      return (
        <>
          <span className={c.sp} />
          <Button variant="soft" onClick={() => (run.mode === 'check' ? checkChannels([ch.id]) : sync())}>
            <Icon name="retry" />
            重试
          </Button>
        </>
      );
    default:
      return (
        <>
          <span className={c.sp} />
          <Button variant="soft" onClick={() => checkChannels([ch.id])}>
            检查
          </Button>
          <Button onClick={sync}>同步</Button>
        </>
      );
  }
}

function More({ ch }: { ch: ListItemRow }) {
  const { removeChannel, showToast } = useActions();
  const [at, setAt] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAt(null), []);
  const copy = () => {
    navigator.clipboard.writeText(ch.url).then(
      () => showToast('链接已复制'),
      (e: unknown) => showToast(`没能复制：${e instanceof Error ? e.message : String(e)}`),
    );
  };
  return (
    <>
      <button type="button" className={c.cb} aria-label="更多" title="更多" aria-haspopup="menu" aria-expanded={at !== null} onClick={(e) => setAt(at ? null : e.currentTarget)}>
        <Icon name="more" />
      </button>
      {at && (
        <Menu
          label="频道操作"
          anchor={at}
          width={240}
          onClose={close}
          entries={[
            { label: '复制链接', sub: bareUrl(ch.url), onSelect: copy },
            'sep',
            {
              label: '移除频道',
              sub: '从列表移除，已下载的文件不动',
              danger: true,
              onSelect: () => {
                removeChannel(ch.id);
                showToast(`已移除「${ch.name ?? channelLabel(ch.url)}」`);
              },
            },
          ]}
        />
      )}
    </>
  );
}
