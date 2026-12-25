import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { maskQuery } from '../../core/args/display';
import { exitState, isLiveRun, unfinishedWork } from '../../core/exit';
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

  const tasks = saving ? live : taskIds;
  const lists = saving ? [] : listIds;
  const rows = [...tasks.map((id) => <TaskRow key={id} id={id} saving={saving} />), ...lists.map((id) => <ListRow key={id} id={id} />)];
  const { title, sub } = saving ? { title: '正在保存录像', sub: '存好后自动退出，最多等 30 秒' } : heading(tasks.length, lists.length, live.length);

  return (
    <Modal
      level={2}
      title={title}
      sub={sub}
      width={480}
      onClose={cancelExit}
      foot={
        <>
          <span className={c.sp} />
          <Button variant="soft" className={s.quit} onClick={() => void confirmExit()}>
            {saving ? '不等了，直接退出' : live.length > 0 ? '保存录像并退出' : '退出'}
          </Button>
          {!saving && (
            <Button autoFocus onClick={cancelExit}>
              {rows.length === 0 ? '留下' : tasks.length === 0 ? '继续同步' : '继续下载'}
            </Button>
          )}
        </>
      }
    >
      {rows.length > 0 && (
        <div className={s.list} role="list">
          {rows.slice(0, SHOWN)}
          {rows.length > SHOWN && <div className={s.more}>还有 {rows.length - SHOWN} 个</div>}
        </div>
      )}
    </Modal>
  );
}

function heading(tasks: number, lists: number, live: number): { title: string; sub?: string } {
  // They can all end while the question is still on screen.
  if (tasks + lists === 0) return { title: '任务都已经结束了' };
  if (tasks === 0) return { title: `${lists} 个列表正在同步`, sub: '退出后同步会停下，重启后要再点一次同步' };
  const title = lists > 0 ? `还有 ${tasks} 个任务和 ${lists} 个列表没完成` : `还有 ${tasks} 个任务没完成`;
  if (live === 0) return { title, sub: '下次打开 App 时会接着下' };
  const save = '退出前会停止录制，把录到的存成文件';
  return { title, sub: tasks > live ? `${save}。其他任务下次接着下` : save };
}

function TaskRow({ id, saving }: { id: string; saving: boolean }) {
  const t = useApp((a) => a.tasks[id]);
  const state = useProgress((p) => (t ? exitState(t, p.byId[id]) : ''));
  if (!t) return null;
  const icon = t.kind === 'music' ? 'music' : 'film';
  return (
    <Row
      thumb={t.meta.thumbnail ? <img src={t.meta.thumbnail} alt="" /> : <Icon name={icon} />}
      title={t.outputName ?? t.meta.title ?? maskQuery(t.url)}
      sub={t.host}
      state={saving ? '正在保存…' : state}
    />
  );
}

function ListRow({ id }: { id: string }) {
  const name = useApp((a) => a.lists[id]?.name);
  return <Row thumb={<Icon name="list" />} title={name ?? ''} sub="列表 · 重启后要再点一次同步" state="正在同步" />;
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
