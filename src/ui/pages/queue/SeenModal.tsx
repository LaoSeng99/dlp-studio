import { maskQuery } from '../../../core/args/display';
import { useT } from '../../../i18n/react';
import type { Lang } from '../../../shared/msg';
import { useActions, useApp } from '../../../store/context';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import f from '../../components/Modal.module.css';
import s from './QueuePage.module.css';

const when = (ms: number, lang: Lang) =>
  new Date(ms).toLocaleString(lang, { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** round6 D1: one seen-before source at a time. Skipping is the default: Enter, Esc and closing all skip. */
export function SeenModal() {
  const { t: tx, lang } = useT();
  const id = useApp((a) => a.seenQueue[0]);
  const t = useApp((a) => (id ? a.tasks[id] : undefined));
  const left = useApp((a) => a.seenQueue.length - 1);
  const { skipSeen, skipAllSeen, downloadAgain } = useActions();
  if (!id || !t?.seen) return null;
  const { past } = t.seen;
  const skip = () => skipSeen(id);

  return (
    <Modal
      title={tx('seen.title')}
      sub={tx('seen.sub')}
      width={500}
      onClose={skip}
      foot={
        <>
          <span className={s.grow} />
          {left > 0 && (
            <Button variant="soft" onClick={skipAllSeen}>
              {tx('seen.skipAll')}
            </Button>
          )}
          <Button variant="soft" onClick={() => downloadAgain(id)}>
            <Icon name="retry" />
            {tx('seen.again')}
          </Button>
          <Button autoFocus onClick={skip}>
            {tx('seen.skip')}
          </Button>
        </>
      }
    >
      <div className={s.seen}>
        <b>{past.title ?? t.meta.title ?? maskQuery(t.url)}</b>
        <span>{tx('seen.finishedAt', { time: when(past.finishedAt, lang) })}</span>
      </div>
      <div className={s.kv}>
        <span>{tx('seen.file')}</span>
        <code title={past.filePath ?? undefined}>{past.filePath ?? '—'}</code>
        <span>{tx('seen.link')}</span>
        <span className={s.src} title={t.url}>
          {maskQuery(t.url)}
        </span>
      </div>
      <div className={f.fh}>{tx('seen.how')}</div>
      {left > 0 && (
        <div className={`${f.fh} ${s.more}`} style={{ marginTop: 10 }}>
          <Icon name="clock" />
          {tx('seen.more', { count: left })}
        </div>
      )}
    </Modal>
  );
}
