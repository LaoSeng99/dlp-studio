import { memo, type ReactNode, useEffect, useRef, useState } from 'react';
import { maskQuery } from '../../../core/args/display';
import { fmtClock, fmtSize, fmtSpeed } from '../../../core/fmt';
import { isPickable } from '../../../core/formats';
import { cardSubtitle, nodeLabel, presetShort, queuePosition } from '../../../core/queue';
import { postprocessLabel, timelineState } from '../../../core/stage';
import { canRetry, type Task } from '../../../core/task';
import { Trans, useT } from '../../../i18n/react';
import { useActions, useApp, useProgress } from '../../../store/context';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import c from '../../components/Card.module.css';
import s from './TaskCard.module.css';

/** Re-renders only when this task's object changes; progress lives in the leaves below (components.md §3.3). */
export const TaskCard = memo(function TaskCard({ id }: { id: string }) {
  const { t: tx, tr } = useT();
  const live = useApp((a) => a.tasks[id]);
  // A removed task is gone from the store before its exit animation ends; keep showing the last state.
  const last = useRef(live);
  if (live) last.current = live;
  const t = live ?? last.current;
  if (!t) return null;
  const warn = t.status === 'waiting-retry' || t.status === 'awaiting-gap' || (t.status === 'done' && !!t.incomplete);
  const tone = t.status === 'failed' ? c.errc : warn ? c.warnc : t.status === 'awaiting-collection' ? c.askc : '';
  return (
    <article className={`glass ${c.card} ${tone}`} data-id={id} data-status={t.status}>
      <Thumb t={t} />
      <div className={c.info}>
        <div>
          <Title t={t} />
          <div className={c.sub}>
            {t.meta.isLive && t.status === 'running' ? <LiveSub t={t} /> : cardSubtitle(t).map(tr).join(' · ')}
            {t.incomplete && <span className={s.subWarn}> · {tx('card.incomplete')}</span>}
            {t.status === 'awaiting-gap' && <span className={s.subWarn}> · {tx('card.gap')}</span>}
          </div>
        </div>
        <Timeline t={t} />
        <div className={c.foot}>
          <Foot t={t} />
        </div>
      </div>
      {t.status === 'waiting-retry' && <RetryActs id={t.id} />}
      {t.status === 'awaiting-gap' && <GapBar t={t} />}
      {t.status === 'awaiting-gap' && <GapActs t={t} />}
      {t.status === 'awaiting-collection' && <CollectionActs id={t.id} />}
      {t.status === 'done' && t.incomplete && <IncompleteActs id={t.id} />}
      {t.status === 'failed' && t.error?.code === 'denied' && <DeniedActs id={t.id} />}
    </article>
  );
});

/** mock I2: resume now, or give up on the missing fragments. */
function RetryActs({ id }: { id: string }) {
  const { retryNow, skipMissing } = useActions();
  const { t } = useT();
  return (
    <div className={s.acts}>
      <Button onClick={() => retryNow(id)}>
        <Icon name="retry" />
        {t('card.retryNow')}
      </Button>
      <Button variant="soft" onClick={() => skipMissing(id)}>
        {t('card.skipMissing')}
      </Button>
    </div>
  );
}

/** round6 G1: where the skipped fragments sit, drawn only for a single fragmented stream (a merged one numbers each stream apart). */
function GapBar({ t }: { t: Task }) {
  const { t: tx } = useT();
  if (t.fragmentTotals.length !== 1) return null;
  const total = t.fragmentTotals[0];
  const cells = Math.min(total, 60);
  const miss = new Set(t.skippedFragments.map((f) => Math.min(cells - 1, Math.floor(((f - 1) * cells) / total))));
  return (
    <div className={s.gapbar} role="img" aria-label={tx('card.gapBar', { count: t.skippedFragments.length, total })}>
      {Array.from({ length: cells }, (_, i) => (
        <i key={i} className={miss.has(i) ? s.miss : undefined} />
      ))}
    </div>
  );
}

/** round6 G1: refill first; after a refill that still misses, accepting becomes the main action. */
function GapActs({ t }: { t: Task }) {
  const { fillGaps, acceptGaps } = useActions();
  const { t: tx } = useT();
  const [busy, setBusy] = useState(false);
  const again = t.gapRound > 0;
  return (
    <div className={s.acts}>
      <Button
        variant={again ? 'soft' : 'pb'}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void fillGaps(t.id).finally(() => setBusy(false));
        }}
      >
        <Icon name="retry" />
        {tx(again ? 'card.fillAgain' : 'card.fill')}
      </Button>
      <Button variant={again ? 'pb' : 'soft'} disabled={busy} onClick={() => acceptGaps(t.id)}>
        {tx(t.gap?.broken ? 'card.giveUp' : 'card.accept')}
      </Button>
    </div>
  );
}

/** round10 P1: nothing has been downloaded yet. */
function CollectionActs({ id }: { id: string }) {
  const { collectionToList, downloadCollection } = useActions();
  const { t } = useT();
  return (
    <div className={s.acts}>
      <Button onClick={() => collectionToList(id)}>
        <Icon name="list" />
        {t('card.toList')}
      </Button>
      <Button variant="soft" onClick={() => downloadCollection(id)}>
        {t('card.allHere')}
      </Button>
    </div>
  );
}

/** mock J1: a refused link is not retried as is; both buttons open the same form. */
function DeniedActs({ id }: { id: string }) {
  const { openRelink } = useActions();
  const { t } = useT();
  return (
    <div className={s.acts}>
      <Button onClick={() => openRelink(id)}>
        <Icon name="link" />
        {t('card.relink')}
      </Button>
      <Button variant="soft" onClick={() => openRelink(id)}>
        {t('card.addHeaders')}
      </Button>
    </div>
  );
}

/** mock I2, incomplete: open it anyway or start over. */
function IncompleteActs({ id }: { id: string }) {
  const { redownload, openFile } = useActions();
  const { t } = useT();
  return (
    <div className={s.acts}>
      <Button onClick={() => openFile(id)}>
        <Icon name="play" />
        {t('common.open')}
      </Button>
      <Button variant="soft" onClick={() => redownload(id)}>
        <Icon name="retry" />
        {t('card.redownload')}
      </Button>
    </div>
  );
}

/** Seconds left until `at`, re-rendered once a second. Only this leaf ticks. */
function useCountdown(at: number | null): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (at === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [at]);
  return at === null ? 0 : Math.max(0, Math.ceil((at - now) / 1000));
}

function Countdown({ at, className }: { at: number | null; className?: string }) {
  return <span className={className}>{fmtClock(useCountdown(at))}</span>;
}

function Title({ t }: { t: Task }) {
  // A typed name beats the direct link's own title, which is usually just "master".
  const title = t.outputName ?? t.meta.title;
  if (title !== undefined) return <div className={c.t}>{title}</div>;
  return (
    <div className={`${c.t} ${c.url}`} title={t.url}>
      {maskQuery(t.url)}
    </div>
  );
}

function Thumb({ t }: { t: Task }) {
  const { t: tx, tr } = useT();
  const running = t.status === 'running' || t.status === 'waiting-retry';
  const cover = t.meta.thumbnail;
  const cls = [s.thumb];
  let img: ReactNode = null;
  if (cover) {
    img =
      t.kind === 'music' ? (
        <>
          <div className={s.blur}>
            <img className={s.sc} src={cover} alt="" />
          </div>
          <div className={s.cover}>
            <img className={s.sc} src={cover} alt="" />
          </div>
        </>
      ) : (
        <img className={s.sc} src={cover} alt="" />
      );
  } else {
    cls.push(s.ph);
    if (t.meta.state === 'pending') cls.push(s.loading);
    if (!running && t.status !== 'awaiting-collection') {
      img = (
        <div className={s.phic}>
          <Icon name={t.kind === 'music' ? 'music' : 'film'} />
          <span>{t.host}</span>
        </div>
      );
    }
  }
  if (running) cls.push(s.dim);
  if (t.status === 'failed') cls.push(s.gray);

  return (
    <div className={cls.join(' ')}>
      {img}
      <span className={s.chip}>{tr(t.choice?.label || presetShort(t))}</span>
      {t.meta.durationSec !== undefined && <span className={s.dur}>{fmtClock(t.meta.durationSec)}</span>}
      <Corner t={t} />
      {t.meta.state === 'pending' && !cover && (
        <span className={s.fetch}>
          <i className={c.mini} />
          {tx('card.fetchingThumb')}
        </span>
      )}
      <Overlay t={t} />
    </div>
  );
}

function Corner({ t }: { t: Task }) {
  const { t: tx } = useT();
  if (t.status === 'queued') return <QueueChip id={t.id} />;
  if (t.status === 'awaiting-name') {
    return (
      <span className={s.q}>
        <Icon name="edit" />
        {tx('card.awaitingName')}
      </span>
    );
  }
  if (t.status === 'awaiting-format') {
    return (
      <span className={s.q}>
        <Icon name="clock" />
        {tx('card.awaitingFormat')}
      </span>
    );
  }
  if (t.status === 'awaiting-dup') {
    return (
      <span className={s.q}>
        <Icon name="check" />
        {tx('card.seen')}
      </span>
    );
  }
  if (t.status === 'awaiting-gap' || t.status === 'awaiting-collection') {
    return (
      <span className={s.q}>
        <Icon name="warn" />
        {tx('card.awaitingYou')}
      </span>
    );
  }
  if (t.status === 'running' && t.meta.isLive) return <span className={s.liveChip}>● {tx('card.live')}</span>;
  if (t.status === 'waiting-retry' && t.autoRetry) {
    return (
      <span className={s.q}>
        <Icon name="clock" />
        {tx('card.autoRetry', { round: t.autoRetry.round })}
      </span>
    );
  }
  return null;
}

/** A number, so only cards whose place changed re-render. */
function QueueChip({ id }: { id: string }) {
  const { t } = useT();
  const n = useApp((a) => queuePosition(a.tasks, a.order, id));
  if (n === null) return null;
  return (
    <span className={s.q}>
      <Icon name="clock" />
      {t('card.queuePlace', { n })}
    </span>
  );
}

function Overlay({ t }: { t: Task }) {
  const { t: tx, tr } = useT();
  if (t.status === 'awaiting-gap' || (t.status === 'done' && t.incomplete)) {
    return (
      <div className={`${s.badge} ${s.still}`} style={{ background: 'var(--warn)' }} role="img" aria-label={tx('card.incomplete')}>
        <Icon name="warn" />
      </div>
    );
  }
  if (t.status === 'awaiting-collection') {
    return (
      <div className={`${s.badge} ${s.still}`} style={{ background: 'var(--accent)' }} role="img" aria-label={tx('card.collection')}>
        <Icon name="list" />
      </div>
    );
  }
  if (t.status === 'done') {
    return (
      <div className={s.badge} style={{ background: 'var(--ok)' }} role="img" aria-label={tx('card.done')}>
        <Icon name="check" />
      </div>
    );
  }
  if (t.status === 'failed') {
    return (
      <div className={`${s.badge} ${s.still}`} style={{ background: 'var(--err)' }} role="img" aria-label={tx('card.failed')}>
        <Icon name="alert" />
      </div>
    );
  }
  if (t.status === 'waiting-retry') {
    return <Countdown at={t.autoRetry?.at ?? null} className={`${s.big} ${s.clock}`} />;
  }
  if (t.status !== 'running') return null;
  const st = t.stage ?? { kind: 'starting' as const };
  if (t.meta.isLive && (st.kind === 'starting' || st.kind === 'download')) return <Elapsed id={t.id} />;
  if (st.kind === 'starting') return <div className={s.lab}>{tx('card.starting')}</div>;
  if (st.kind === 'download') return <Percent id={t.id} />;
  return (
    <>
      <div className={s.shimmer} />
      <div className={s.lab}>{st.kind === 'verifying' ? tx('card.verifying') : tr(postprocessLabel(st.name))}</div>
    </>
  );
}

/** mock H1: a live recording has no percent, only the time recorded so far. */
function Elapsed({ id }: { id: string }) {
  const sec = useProgress((p) => p.byId[id]?.elapsed ?? null);
  return <div className={`${s.big} ${s.liveClock}`}>{fmtClock(sec ?? 0)}</div>;
}

function LiveSub({ t }: { t: Task }) {
  const { t: tx } = useT();
  const bytes = useProgress((p) => p.byId[t.id]?.downloaded ?? null);
  return (
    <>
      {t.host} · {tx('card.recorded', { size: bytes === null ? '—' : fmtSize(bytes) })}
    </>
  );
}

function Percent({ id }: { id: string }) {
  const { t } = useT();
  const pct = useProgress((p) => p.byId[id]?.percent ?? null);
  if (pct === null) return <div className={s.lab}>{t('card.downloading')}</div>;
  return (
    <div className={s.big}>
      {Math.floor(pct)}
      <small>%</small>
    </div>
  );
}

function Timeline({ t }: { t: Task }) {
  const { tr } = useT();
  const { cur, past, error } = timelineState(t.plan, t.stage, t.status);
  return (
    <div className={`${s.tl} ${error ? s.err : ''}`}>
      {t.plan.nodes.map((n, i) => (
        <div key={n} className={`${s.s} ${i < past ? s.past : ''} ${i === cur ? s.cur : ''}`}>
          <div className={s.dot} />
          {tr(nodeLabel(n, t.plan, t.meta.isLive))}
        </div>
      ))}
    </div>
  );
}

function Foot({ t }: { t: Task }) {
  const { cancel, retryTask, openFile, revealFile, openPicker } = useActions();
  const { t: tx, tr } = useT();
  const x = (
    <button type="button" className={c.cb} aria-label={tx('common.cancel')} title={tx('common.cancel')} onClick={() => cancel(t.id)}>
      <Icon name="x" />
    </button>
  );
  // round7 C1: left of the cancel button, or last on a finished card.
  const cmd = t.segments ? <CmdButton id={t.id} /> : null;
  switch (t.status) {
    case 'awaiting-name':
      return (
        <>
          <NamingPlace id={t.id} />
          <span className={c.sp} />
          {cmd}
          {x}
        </>
      );
    case 'queued':
      return (
        <>
          <span>{tx('card.waitingSlot')}</span>
          <span className={c.sp} />
          {t.streams && !t.meta.isLive && isPickable(t.streams, t.kind) && (
            <Button variant="soft" onClick={() => openPicker(t.id)}>
              {tx('card.formats')}
            </Button>
          )}
          {cmd}
          {x}
        </>
      );
    case 'awaiting-format':
      return (
        <>
          {t.streams ? <Button onClick={() => openPicker(t.id)}>{tx('card.chooseFormats')}</Button> : <span>{tx('card.readingFormats')}</span>}
          <span className={c.sp} />
          {cmd}
          {x}
        </>
      );
    case 'running':
      if (t.meta.isLive && t.stage?.kind !== 'postprocess' && t.stage?.kind !== 'verifying') {
        return (
          <>
            <span>{tx('card.recording')}</span>
            <span className={c.sp} />
            <StopLive id={t.id} />
            {cmd}
            {x}
          </>
        );
      }
      return (
        <>
          <RunningFoot t={t} />
          <span className={c.sp} />
          {cmd}
          {x}
        </>
      );
    case 'done':
      if (t.incomplete) {
        return (
          <>
            <span className={c.w}>{tx('card.incompleteNote', { what: t.incomplete })}</span>
            <span className={c.sp} />
            {cmd}
          </>
        );
      }
      return (
        <>
          <Button onClick={() => openFile(t.id)}>
            <Icon name="play" />
            {tx('common.open')}
          </Button>
          <Button variant="soft" onClick={() => revealFile(t.id)}>
            <Icon name="folder" />
            {tx('card.location')}
          </Button>
          <span className={c.sp} />
          {cmd}
        </>
      );
    case 'awaiting-dup':
      return (
        <>
          <span>{tx('card.awaitingYou')}</span>
          <span className={c.sp} />
          {cmd}
          {x}
        </>
      );
    case 'awaiting-collection': {
      const n = t.collection?.count;
      return (
        <>
          <span>{n ? tx('card.isCollectionOf', { count: n }) : tx('card.isCollection')}</span>
          <span className={c.sp} />
          {cmd}
          {x}
        </>
      );
    }
    case 'awaiting-gap': {
      const what = t.gap?.reason ?? '';
      const text = t.gap?.broken ? tr(what) : t.gapRound > 0 ? tx('card.gapRefilled', { count: t.gapRound, what }) : tx('card.gapFirst', { what });
      return (
        <>
          <span className={c.w}>{text}</span>
          <span className={c.sp} />
          {cmd}
        </>
      );
    }
    case 'waiting-retry': {
      const n = t.autoRetry?.fragment ?? null;
      const clock = <Countdown at={t.autoRetry?.at ?? null} />;
      return (
        <>
          <span className={c.w}>
            <span>{n === null ? <Trans k="card.retrySome" components={{ clock }} /> : <Trans k="card.retryFragment" values={{ n }} components={{ clock }} />}</span>
          </span>
          <span className={c.sp} />
          {cmd}
          {x}
        </>
      );
    }
    case 'failed':
      return (
        <>
          <span className={c.e}>{t.error && tr(t.error.message)}</span>
          {canRetry(t) && (
            <Button variant="soft" onClick={() => retryTask(t.id)}>
              <Icon name="retry" />
              {tx('common.retry')}
            </Button>
          )}
          {cmd}
        </>
      );
    default:
      return null;
  }
}

function CmdButton({ id }: { id: string }) {
  const { openSheet } = useActions();
  const { t } = useT();
  return (
    <button type="button" className={c.cb} aria-label={t('common.command')} title={t('common.command')} onClick={() => openSheet({ kind: 'task', id })}>
      <Icon name="code" />
    </button>
  );
}

/** The name window covers the cards, so the card only says where it stands in line (round5 K1). */
function NamingPlace({ id }: { id: string }) {
  const { t } = useT();
  const first = useApp((a) => a.naming[0] === id);
  return <span>{t(first ? 'card.naming' : 'card.namingLater')}</span>;
}

/** Stays disabled after one click: yt-dlp is finishing up and the card moves to its last step when it starts post-processing. */
function StopLive({ id }: { id: string }) {
  const { stopLive } = useActions();
  const { t } = useT();
  const [sent, setSent] = useState(false);
  return (
    <Button
      disabled={sent}
      onClick={() => {
        setSent(true);
        void stopLive(id);
      }}
    >
      <Icon name="stop" />
      {t(sent ? 'card.saving' : 'card.stopAndSave')}
    </Button>
  );
}

function RunningFoot({ t }: { t: Task }) {
  const { t: tx } = useT();
  const st = t.stage;
  if (t.retry) {
    const { fragment: n, attempt, max } = t.retry;
    return (
      <span className={c.w}>
        <Icon name="retry" />
        {n === null ? tx('card.retrying', { attempt, max }) : tx('card.fragmentRetrying', { n, attempt, max })}
      </span>
    );
  }
  if (!st || st.kind === 'starting') return <span>{tx('card.readingFormat')}</span>;
  if (st.kind === 'verifying') return <span>{tx('card.ffprobe')}</span>;
  if (st.kind === 'postprocess') return <span>{tx('card.ffmpeg')}</span>;
  return <Stats id={t.id} />;
}

function Stats({ id }: { id: string }) {
  const { t } = useT();
  const speed = useProgress((p) => p.byId[id]?.speed ?? null);
  const eta = useProgress((p) => p.byId[id]?.eta ?? null);
  return (
    <>
      <span>{speed === null ? '—' : fmtSpeed(speed)}</span>
      <span>·</span>
      <span>{t('card.timeLeft', { time: eta === null ? '—' : fmtClock(eta) })}</span>
    </>
  );
}
