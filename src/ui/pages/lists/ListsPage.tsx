import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { aggregateList } from '../../../core/listSync';
import { useT } from '../../../i18n/react';
import { useActions, useApp } from '../../../store/context';
import c from '../../components/Card.module.css';
import { CardSlot, SecSlot } from '../../components/CardSlot';
import { ConfirmModal } from '../../components/ConfirmModal';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import l from '../../components/layout.module.css';
import { Enter } from '../../motion/Enter';
import { ChannelCard } from './ChannelCard';
import { ListHead } from './ListHead';
import s from './ListsPage.module.css';
import { NewListModal } from './NewListModal';

export function ListsPage() {
  const creating = useApp((a) => a.newList !== null);
  return (
    <>
      <Current />
      {creating && <NewListModal />}
    </>
  );
}

function Current() {
  const list = useApp((a) => (a.currentListId ? a.lists[a.currentListId] : undefined));
  const [deleting, setDeleting] = useState<string | null>(null);
  const close = useCallback(() => setDeleting(null), []);
  if (!list) return <NoLists />;
  return (
    <>
      <Enter i={0} className={s.tabs}>
        <Tabs />
      </Enter>
      <Enter i={1}>
        <ListHead key={list.id} list={list} onDelete={() => setDeleting(list.id)} />
      </Enter>
      {list.redownloadNext && <RedownloadWarning listId={list.id} />}
      {/* Keyed: another list's channels replace these at once instead of sliding out one by one. */}
      <Channels key={list.id} listId={list.id} />
      {deleting && <DeleteList id={deleting} onClose={close} />}
    </>
  );
}

function DeleteList({ id, onClose }: { id: string; onClose(): void }) {
  const name = useApp((a) => a.lists[id]?.name);
  const n = useApp((a) => a.channelIds[id]?.length ?? 0);
  const busy = useApp((a) => aggregateList(a.channelIds[id] ?? [], a.runs).busy);
  const { deleteList } = useActions();
  const { t } = useT();
  if (name === undefined) return null;
  return (
    <ConfirmModal
      title={t('lists.deleteTitle', { name })}
      sub={t(busy ? 'lists.deleteBusySub' : 'lists.deleteSub', { count: n })}
      ok={t('common.delete')}
      danger
      onClose={onClose}
      onOk={() => void deleteList(id)}
    />
  );
}

/** round8 L1 */
function NoLists() {
  const { t } = useT();
  const { openNewList } = useActions();
  return (
    <div className={l.qempty}>
      <div className={l.ic}>
        <Icon name="list" />
      </div>
      <b>{t('lists.emptyTitle')}</b>
      <div>
        {t('lists.emptyWhat')}
        <br />
        {t('lists.emptySync')}
      </div>
      <Button onClick={() => openNewList()}>
        <Icon name="plus" />
        {t('lists.new')}
      </Button>
    </div>
  );
}

function Tabs() {
  const { t } = useT();
  const order = useApp((a) => a.listOrder);
  const { openNewList } = useActions();
  return (
    <>
      {order.map((id) => (
        <Tab key={id} id={id} />
      ))}
      <button type="button" className={`${s.tab} ${s.add}`} onClick={() => openNewList()}>
        <Icon name="plus" />
        {t('lists.new')}
      </button>
    </>
  );
}

function Tab({ id }: { id: string }) {
  const name = useApp((a) => a.lists[id]?.name);
  const n = useApp((a) => a.channelIds[id]?.length ?? 0);
  const on = useApp((a) => a.currentListId === id);
  const busy = useApp((a) => aggregateList(a.channelIds[id] ?? [], a.runs).busy);
  const { selectList } = useActions();
  const { t } = useT();
  return (
    <button type="button" aria-pressed={on} className={on ? `${s.tab} ${s.on}` : s.tab} onClick={() => selectList(id)}>
      <span>{name}</span>
      <small>{n}</small>
      {busy && <i className={c.mini} role="img" aria-label={t('lists.syncing')} />}
    </button>
  );
}

function RedownloadWarning({ listId }: { listId: string }) {
  const { t } = useT();
  const n = useApp((a) => (a.channelIds[listId] ?? []).reduce((sum, ch) => sum + (a.channels[ch].total ?? 0), 0));
  return (
    <div className={s.warn}>
      <Icon name="warn" />
      {n > 0 ? t('lists.redownloadWarnOf', { count: n }) : t('lists.redownloadWarn')}
    </div>
  );
}

function Channels({ listId }: { listId: string }) {
  const { t } = useT();
  const ids = useApp((a) => a.channelIds[listId]);
  const prev = useRef(ids);
  const afterExit = prev.current.some((id) => !ids.includes(id));
  useEffect(() => {
    prev.current = ids;
  });
  return (
    <div className={l.scroll}>
      <Enter i={2} className={l.grid}>
        <AnimatePresence mode="popLayout" initial={false}>
          <SecSlot key="sec" afterExit={afterExit} className={`${l.sec} ${s.sec}`}>
            {t('lists.channels')}<small>{ids.length}</small>
            <AddChannel listId={listId} />
          </SecSlot>
          {ids.length === 0 && (
            <div key="none" className={s.none}>
              {t('lists.noChannels')}
            </div>
          )}
          {ids.map((id) => (
            <CardSlot key={id} afterExit={afterExit}>
              <ChannelCard id={id} />
            </CardSlot>
          ))}
        </AnimatePresence>
      </Enter>
    </div>
  );
}

function AddChannel({ listId }: { listId: string }) {
  const { addChannels } = useActions();
  const { t } = useT();
  const [text, setText] = useState('');
  const add = () => {
    if (addChannels(listId, text) > 0) setText('');
  };
  return (
    <div className={`glass ${s.addch}`}>
      <Icon name="plus" />
      <input
        aria-label={t('lists.channelLink')}
        placeholder={t('lists.channelPlaceholder')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add();
        }}
      />
      <button type="button" onClick={add}>
        {t('common.add')}
      </button>
    </div>
  );
}
