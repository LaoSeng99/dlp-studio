import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { maskQuery } from '../../core/args/display';
import { exitState, isLiveRun, unfinishedWork } from '../../core/exit';
import { useT } from '../../i18n/react';
import { type Msg, msg } from '../../shared/msg';
import { useActions, useApp, useProgress } from '../../store/context';
import c from '../components/Card.module.css';
import { Button } from '../components/controls';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import s from './ExitModal.module.css';

const SHOWN = 3;

/** mock `openExit` (round3 D1). */
export function ExitModal() {
  const exiting = useApp((a) => a.exiting);
  return exiting && <Exit saving={exiting === 'saving'} />;
}

function Exit({ saving }: { saving: boolean }) {
  const taskIds = useApp(useShallow((a) => unfinishedWork(a.tasks, a.order, {}, {}).taskIds));
  const listIds = useApp(useShallow((a) => unfinishedWork({}, [], a.channelIds, a.runs).listIds));
  const live = useApp(useShallow((a) => taskIds.filter((id) => isLiveRun(a.tasks[id]))));
  const { cancelExit, confirmExit } = useActions();
  const { t, tr } = useT();

  const tasks = saving ? live : taskIds;
  const lists = saving ? [] : listIds;
  const rows = [...tasks.map((id) => <TaskRow key={id} id={id} saving={saving} />), ...lists.map((id) => <ListRow key={id} id={id} />)];
  const { title, sub } = saving ? { title: msg('exit.savingTitle'), sub: msg('exit.savingSub') } : heading(tasks.length, lists.length, live.length);

  return (
    <Modal
      level={2}
      title={tr(title)}
      sub={sub && tr(sub)}
      width={480}
      onClose={cancelExit}
      foot={
        <>
          <span className={c.sp} />
          <Button variant="soft" className={s.quit} onClick={() => void confirmExit()}>
            {t(saving ? 'exit.quitNow' : live.length > 0 ? 'exit.saveAndQuit' : 'exit.quit')}
          </Button>
          {!saving && (
            <Button autoFocus onClick={cancelExit}>
              {t(rows.length === 0 ? 'exit.stay' : tasks.length === 0 ? 'exit.keepSyncing' : 'exit.keepDownloading')}
            </Button>
          )}
        </>
      }
    >
      {rows.length > 0 && (
        <div className={s.list} role="list">
          {rows.slice(0, SHOWN)}
          {rows.length > SHOWN && <div className={s.more}>{t('exit.more', { count: rows.length - SHOWN })}</div>}
        </div>
      )}
    </Modal>
  );
}

function heading(tasks: number, lists: number, live: number): { title: Msg; sub?: Msg } {
  // They can all end while the question is still on screen.
  if (tasks + lists === 0) return { title: msg('exit.allEnded') };
  if (tasks === 0) return { title: msg('exit.listsSyncing', { count: lists }), sub: msg('exit.listsSyncingSub') };
  const title =
    lists > 0 ? msg('exit.unfinishedBoth', { tasks: msg('count.tasks', { count: tasks }), lists: msg('count.lists', { count: lists }) }) : msg('exit.unfinished', { count: tasks });
  if (live === 0) return { title, sub: msg('exit.resumeSub') };
  return { title, sub: msg(tasks > live ? 'exit.liveAndOthersSub' : 'exit.liveSub') };
}

function TaskRow({ id, saving }: { id: string; saving: boolean }) {
  const { t: tx, tr } = useT();
  const t = useApp((a) => a.tasks[id]);
  // As text: a new message object on every read would never settle.
  const state = useProgress((p) => (t ? tr(exitState(t, p.byId[id])) : ''));
  if (!t) return null;
  const icon = t.kind === 'music' ? 'music' : 'film';
  return (
    <Row
      thumb={t.meta.thumbnail ? <img src={t.meta.thumbnail} alt="" /> : <Icon name={icon} />}
      title={t.outputName ?? t.meta.title ?? maskQuery(t.url)}
      sub={t.host}
      state={saving ? tx('exit.saving') : state}
    />
  );
}

function ListRow({ id }: { id: string }) {
  const { t } = useT();
  const name = useApp((a) => a.lists[id]?.name);
  return <Row thumb={<Icon name="list" />} title={name ?? ''} sub={t('exit.listSub')} state={t('exit.listState')} />;
}

function Row({ thumb, title, sub, state }: { thumb: ReactNode; title: string; sub: string; state: string }) {
  return (
    <div className={s.row} role="listitem">
      <div className={s.thumb}>{thumb}</div>
      <div className={s.main}>
        <div className={`${c.t} ${s.t}`} title={title}>
          {title}
        </div>
        <div className={c.sub}>{sub}</div>
      </div>
      <span className={s.state}>{state}</span>
    </div>
  );
}
