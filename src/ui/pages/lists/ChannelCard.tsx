import { memo, type ReactNode, useCallback, useRef, useState } from 'react';
import { type ChannelRun, channelLabel, isBusy, type SyncResult } from '../../../core/listSync';
import { Trans, useT } from '../../../i18n/react';
import { type Msg, msg } from '../../../shared/msg';
import { useActions, useApp, useProgress } from '../../../store/context';
import { channelProgressId, type ListItemRow } from '../../../store/slices/lists';
import { errText } from '../../../store/types';
import { Ago } from '../../components/Ago';
import c from '../../components/Card.module.css';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Menu } from '../../components/Menu';
import s from './ChannelCard.module.css';

const bareUrl = (url: string) => url.replace(/^https?:\/\//i, '');

/** mock `chCard`. `runs` only changes between videos; the percent lives in the Bar leaf. */
export const ChannelCard = memo(function ChannelCard({ id }: { id: string }) {
  const { t } = useT();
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
          <Stat n={ch.total} label={t('channel.total')} />
          <Stat n={ch.recorded} label={t('channel.recorded')} title={t('channel.recordedTitle')} />
          <Stat n={run?.phase === 'list' ? '…' : redownload ? ch.total : ch.fresh} label={t(redownload ? 'channel.toDownload' : 'channel.fresh')} hot />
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
  const { t } = useT();
  return (
    <div className={hot ? `${s.stat} ${s.new}` : s.stat} title={n === null ? t('channel.unknownCount') : title}>
      <b>{n ?? '—'}</b>
      <span>{label}</span>
    </div>
  );
}

const summary = (r: SyncResult): Msg[] =>
  (['added', 'failed', 'skipped', 'live'] as const).filter((k) => r[k] > 0).map((k) => msg(`channel.${k}`, { count: r[k] }));

function Status({ ch, run }: { ch: ListItemRow; run: ChannelRun | undefined }) {
  const { t, tr } = useT();
  const limit = useApp((a) => a.settings.downloadLimit);
  const line = (body: ReactNode, tone = '') => <div className={`${s.st} ${tone}`}>{body}</div>;
  const nothing = line(<><Icon name="check" /><span>{t('channel.nothingNew')}</span></>, s.ok);
  switch (run?.phase) {
    case 'wait':
      return (
        <>
          <Bar id={ch.id} i={run.i} n={run.n} />
          {line(<><Icon name="clock" /><span>{t('channel.waiting', { count: limit })}</span></>)}
        </>
      );
    case 'list':
      return (
        <>
          <div className={`${s.bar} ${s.ind}`}>
            <i />
          </div>
          {line(<><i className={c.mini} /><span>{t('channel.listing')}</span></>)}
        </>
      );
    case 'dl':
      return (
        <>
          <Bar id={ch.id} i={run.i} n={run.n} />
          {line(<><span>{t('channel.item', { i: Math.min(run.i + 1, run.n), n: run.n })}</span><b title={run.current ?? undefined}>{run.current}</b></>)}
        </>
      );
    case 'done': {
      const r = run.result;
      if (r.added + r.failed === 0) return nothing;
      const text = summary(r).map(tr).join(' · ');
      return line(<><Icon name={r.failed > 0 ? 'warn' : 'check'} /><span title={text}>{text}</span></>, r.failed > 0 ? s.warn : s.ok);
    }
    case 'checked':
      if (ch.fresh === 0) return nothing;
      return line(ch.fresh === null ? <span>{t('channel.checkedUnknown', { count: ch.total ?? 0 })}</span> : <span><Trans k="channel.checkedFresh" values={{ count: ch.fresh }} /></span>);
    case 'error': {
      const why = run.error === null ? undefined : tr(run.error);
      return line(<span title={why}>{why}</span>, s.err);
    }
    default:
      return line(<span><Trans k="channel.lastSynced" components={{ ago: <Ago at={ch.lastSyncedAt} /> }} /></span>);
  }
}

/** Never steps back inside one video: its audio starts from 0% again after the picture. */
function Bar({ id, i, n }: { id: string; i: number; n: number }) {
  const { t } = useT();
  const pct = useProgress((p) => p.byId[channelProgressId(id)]?.percent ?? 0);
  const top = useRef({ i, pct: 0 });
  top.current = { i, pct: top.current.i === i ? Math.max(top.current.pct, pct) : pct };
  const done = n === 0 ? 0 : Math.min(1, (i + top.current.pct / 100) / n);
  return (
    <div className={s.bar} role="progressbar" aria-label={t('channel.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
      <i style={{ width: `${(done * 100).toFixed(1)}%` }} />
    </div>
  );
}

function Foot({ ch, run }: { ch: ListItemRow; run: ChannelRun | undefined }) {
  const { checkChannels, syncChannels, stopChannel } = useActions();
  const { t } = useT();
  const sync = () => syncChannels([ch.id]);
  if (isBusy(run)) {
    return (
      <>
        {run?.phase === 'dl' && <span>{t(run.redownload ? 'channel.redownloading' : 'channel.onlyNew')}</span>}
        <span className={c.sp} />
        <button type="button" className={c.cb} aria-label={t('common.stop')} title={t('common.stop')} onClick={() => stopChannel(ch.id)}>
          <Icon name="x" />
        </button>
      </>
    );
  }
  switch (run?.phase) {
    case 'done':
      return (
        <>
          <span>{run.result.failed > 0 ? t('channel.failedRetryNext') : <Ago at={ch.lastSyncedAt} />}</span>
          <span className={c.sp} />
          <Button variant="soft" onClick={sync}>
            {t('channel.syncAgain')}
          </Button>
        </>
      );
    case 'checked':
      return (
        <>
          <span>{t('channel.checked')}</span>
          <span className={c.sp} />
          <Button onClick={sync}>{t('channel.sync')}</Button>
        </>
      );
    case 'error':
      return (
        <>
          <span className={c.sp} />
          <Button variant="soft" onClick={() => (run.mode === 'check' ? checkChannels([ch.id]) : sync())}>
            <Icon name="retry" />
            {t('common.retry')}
          </Button>
        </>
      );
    default:
      return (
        <>
          <span className={c.sp} />
          <Button variant="soft" onClick={() => checkChannels([ch.id])}>
            {t('channel.check')}
          </Button>
          <Button onClick={sync}>{t('channel.sync')}</Button>
        </>
      );
  }
}

function More({ ch }: { ch: ListItemRow }) {
  const { removeChannel, showToast } = useActions();
  const { t } = useT();
  const [at, setAt] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAt(null), []);
  const copy = () => {
    navigator.clipboard.writeText(ch.url).then(
      () => showToast(msg('common.linkCopied')),
      (e: unknown) => showToast(msg('common.cannotCopy', { why: errText(e) })),
    );
  };
  return (
    <>
      <button type="button" className={c.cb} aria-label={t('common.more')} title={t('common.more')} aria-haspopup="menu" aria-expanded={at !== null} onClick={(e) => setAt(at ? null : e.currentTarget)}>
        <Icon name="more" />
      </button>
      {at && (
        <Menu
          label={t('channel.actions')}
          anchor={at}
          width={240}
          onClose={close}
          entries={[
            { label: t('common.copyLink'), sub: bareUrl(ch.url), onSelect: copy },
            'sep',
            {
              label: t('channel.remove'),
              sub: t('channel.removeSub'),
              danger: true,
              onSelect: () => {
                removeChannel(ch.id);
                showToast(msg('channel.removed', { name: ch.name ?? channelLabel(ch.url) }));
              },
            },
          ]}
        />
      )}
    </>
  );
}
