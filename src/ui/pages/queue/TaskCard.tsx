import { memo, type ReactNode } from 'react';
import { maskQuery } from '../../../core/args/display';
import { fmtClock, fmtSpeed } from '../../../core/fmt';
import { cardSubtitle, nodeLabel, presetShort, queuePosition } from '../../../core/queue';
import { postprocessLabel, timelineState } from '../../../core/stage';
import type { Task } from '../../../core/task';
import { useActions, useApp, useProgress } from '../../../store/context';
import { presetFor } from '../../../store/slices/queue';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import s from './TaskCard.module.css';

/** Re-renders only when this task's object changes; progress lives in the leaves below (components.md §3.3). */
export const TaskCard = memo(function TaskCard({ id }: { id: string }) {
  const t = useApp((a) => a.tasks[id]);
  if (!t) return null;
  return (
    <article className={`glass ${s.card} ${t.status === 'failed' ? s.errc : ''}`} data-id={id} data-status={t.status}>
      <Thumb t={t} />
      <div className={s.info}>
        <div>
          <Title t={t} />
          <div className={s.sub}>{cardSubtitle(t)}</div>
        </div>
        <Timeline t={t} />
        <div className={s.foot}>
          <Foot t={t} />
        </div>
      </div>
    </article>
  );
});

function Title({ t }: { t: Task }) {
  if (t.meta.title !== undefined) return <div className={s.t}>{t.meta.title}</div>;
  return (
    <div className={`${s.t} ${s.url}`} title={t.url}>
      {maskQuery(t.url)}
    </div>
  );
}

function Thumb({ t }: { t: Task }) {
  const running = t.status === 'running';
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
    if (!running) {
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
      <span className={s.chip}>{presetShort(presetFor(t.presetId).base)}</span>
      {t.meta.durationSec !== undefined && <span className={s.dur}>{fmtClock(t.meta.durationSec)}</span>}
      <Corner t={t} />
      {t.meta.state === 'pending' && !cover && (
        <span className={s.fetch}>
          <i className={s.mini} />
          获取预览图
        </span>
      )}
      <Overlay t={t} />
    </div>
  );
}

function Corner({ t }: { t: Task }) {
  if (t.status === 'queued') return <QueueChip id={t.id} />;
  if (t.status === 'awaiting-name') {
    return (
      <span className={s.q}>
        <Icon name="edit" />
        等你命名
      </span>
    );
  }
  if (t.status === 'awaiting-format') {
    return (
      <span className={s.q}>
        <Icon name="clock" />
        等你选规格
      </span>
    );
  }
  return null;
}

/** A number, so only cards whose place changed re-render. */
function QueueChip({ id }: { id: string }) {
  const n = useApp((a) => queuePosition(a.tasks, a.order, id));
  if (n === null) return null;
  return (
    <span className={s.q}>
      <Icon name="clock" />
      排队 #{n}
    </span>
  );
}

function Overlay({ t }: { t: Task }) {
  if (t.status === 'done') {
    return (
      <div className={s.badge} style={{ background: 'var(--ok)' }} role="img" aria-label="已完成">
        <Icon name="check" />
      </div>
    );
  }
  if (t.status === 'failed') {
    return (
      <div className={`${s.badge} ${s.still}`} style={{ background: 'var(--err)' }} role="img" aria-label="失败">
        <Icon name="alert" />
      </div>
    );
  }
  if (t.status !== 'running') return null;
  const st = t.stage ?? { kind: 'starting' as const };
  if (st.kind === 'starting') return <div className={s.lab}>正在启动…</div>;
  if (st.kind === 'download') return <Percent id={t.id} />;
  return (
    <>
      <div className={s.shimmer} />
      <div className={s.lab}>{postprocessLabel(st.name)}中…</div>
    </>
  );
}

function Percent({ id }: { id: string }) {
  const pct = useProgress((p) => p.byId[id]?.percent ?? null);
  if (pct === null) return <div className={s.lab}>下载中…</div>;
  return (
    <div className={s.big}>
      {Math.floor(pct)}
      <small>%</small>
    </div>
  );
}

function Timeline({ t }: { t: Task }) {
  const { cur, past, error } = timelineState(t.plan, t.stage, t.status);
  return (
    <div className={`${s.tl} ${error ? s.err : ''}`}>
      {t.plan.nodes.map((n, i) => (
        <div key={n} className={`${s.s} ${i < past ? s.past : ''} ${i === cur ? s.cur : ''}`}>
          <div className={s.dot} />
          {nodeLabel(n, t.plan)}
        </div>
      ))}
    </div>
  );
}

function Foot({ t }: { t: Task }) {
  const { cancel, retryTask } = useActions();
  const x = (
    <button type="button" className={s.cb} aria-label="取消" title="取消" onClick={() => cancel(t.id)}>
      <Icon name="x" />
    </button>
  );
  switch (t.status) {
    case 'awaiting-name':
      return (
        <>
          <NamingPlace id={t.id} />
          <span className={s.sp} />
          {x}
        </>
      );
    case 'queued':
      return (
        <>
          <span>等待空位</span>
          <span className={s.sp} />
          {x}
        </>
      );
    case 'awaiting-format':
      return (
        <>
          <span>{t.meta.state === 'pending' ? '正在读取可用规格…' : ''}</span>
          <span className={s.sp} />
          {x}
        </>
      );
    case 'running':
      return (
        <>
          <RunningFoot t={t} />
          <span className={s.sp} />
          {x}
        </>
      );
    case 'done':
      // Wired in step 8, when the platform gets a shell API.
      return (
        <>
          <Button disabled>
            <Icon name="play" />
            打开
          </Button>
          <Button variant="soft" disabled>
            <Icon name="folder" />
            位置
          </Button>
        </>
      );
    case 'failed':
      return (
        <>
          <span className={s.e}>{t.error?.message}</span>
          <Button variant="soft" onClick={() => retryTask(t.id)}>
            <Icon name="retry" />
            重试
          </Button>
        </>
      );
    default:
      return null;
  }
}

/** The name window covers the cards, so the card only says where it stands in line (round5 K1). */
function NamingPlace({ id }: { id: string }) {
  const first = useApp((a) => a.naming[0] === id);
  return <span>{first ? '正在命名…' : '排在上一个之后命名'}</span>;
}

function RunningFoot({ t }: { t: Task }) {
  const st = t.stage;
  if (t.retry) {
    const at = t.retry.fragment === null ? '' : `片段 ${t.retry.fragment} `;
    return (
      <span className={s.w}>
        <Icon name="retry" />
        {at}重试中 {t.retry.attempt}/{t.retry.max}
      </span>
    );
  }
  if (!st || st.kind === 'starting') return <span>读取格式</span>;
  if (st.kind === 'postprocess') return <span>ffmpeg 处理中，没有百分比</span>;
  return <Stats id={t.id} />;
}

function Stats({ id }: { id: string }) {
  const speed = useProgress((p) => p.byId[id]?.speed ?? null);
  const eta = useProgress((p) => p.byId[id]?.eta ?? null);
  return (
    <>
      <span>{speed === null ? '—' : fmtSpeed(speed)}</span>
      <span>·</span>
      <span>剩 {eta === null ? '—' : fmtClock(eta)}</span>
    </>
  );
}
