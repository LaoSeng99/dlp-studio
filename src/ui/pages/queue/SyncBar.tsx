import { useShallow } from 'zustand/react/shallow';
import { aggregateList, channelLabel } from '../../../core/listSync';
import { Trans, useT } from '../../../i18n/react';
import { msg } from '../../../shared/msg';
import type { AppState } from '../../../store';
import { useActions, useApp } from '../../../store/context';
import c from '../../components/Card.module.css';
import { Button } from '../../components/controls';
import s from './QueuePage.module.css';


/** The first busy list, since syncs take slots from the downloads on this page. */
const selectBusy = (a: AppState) => {
  for (const id of a.listOrder) {
    const { current } = aggregateList(a.channelIds[id] ?? [], a.runs);
    if (!current) continue;
    const ch = a.channels[current];
    const run = a.runs[current];
    return { id, list: a.lists[id].name, mode: run.mode, phase: run.phase, i: Math.min(run.i + 1, run.n), n: run.n, channel: ch.name ?? channelLabel(ch.url) };
  }
  return null;
};

export function SyncBar() {
  const busy = useApp(useShallow(selectBusy));
  const { selectList, setView } = useActions();
  const { t } = useT();
  if (!busy) return null;
  const { list, channel, i, n } = busy;
  const text = busy.phase === 'dl' ? msg('syncBar.item', { channel, i, n }) : msg(busy.phase === 'list' ? 'syncBar.listing' : 'syncBar.waiting', { channel });
  return (
    <div className={`glass ${s.syncbar}`} data-syncbar>
      <i className={c.mini} />
      <span>
        <Trans k={busy.mode === 'check' ? 'syncBar.checking' : 'syncBar.syncing'} values={{ list, text }} />
      </span>
      <Button
        variant="soft"
        onClick={() => {
          selectList(busy.id);
          setView('lists');
        }}
      >
        {t('syncBar.view')}
      </Button>
    </div>
  );
}
