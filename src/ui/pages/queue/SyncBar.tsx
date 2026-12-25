import { useShallow } from 'zustand/react/shallow';
import { aggregateList, channelLabel, type ChannelRun } from '../../../core/listSync';
import type { AppState } from '../../../store';
import { useActions, useApp } from '../../../store/context';
import c from '../../components/Card.module.css';
import { Button } from '../../components/controls';
import s from './QueuePage.module.css';

const doing = (r: ChannelRun) => (r.phase === 'dl' ? `第 ${Math.min(r.i + 1, r.n)}/${r.n} 个` : r.phase === 'list' ? '正在列出视频' : '等待空位');

/** The first busy list, since syncs take slots from the downloads on this page. */
const selectBusy = (a: AppState) => {
  for (const id of a.listOrder) {
    const { current } = aggregateList(a.channelIds[id] ?? [], a.runs);
    if (!current) continue;
    const ch = a.channels[current];
    const run = a.runs[current];
    return { id, list: a.lists[id].name, mode: run.mode, text: `${ch.name ?? channelLabel(ch.url)} ${doing(run)}` };
  }
  return null;
};

export function SyncBar() {
  const busy = useApp(useShallow(selectBusy));
  const { selectList, setView } = useActions();
  if (!busy) return null;
  return (
    <div className={`glass ${s.syncbar}`} data-syncbar>
      <i className={c.mini} />
      <span>
        列表 <b>{busy.list}</b> {busy.mode === 'check' ? '检查中' : '同步中'} · {busy.text}
      </span>
      <Button
        variant="soft"
        onClick={() => {
          selectList(busy.id);
          setView('lists');
        }}
      >
        查看
      </Button>
    </div>
  );
}
