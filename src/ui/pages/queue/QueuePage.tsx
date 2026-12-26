import { AnimatePresence } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { queueSections } from '../../../core/queue';
import { canRetry } from '../../../core/task';
import { Trans, useT } from '../../../i18n/react';
import type { AppState } from '../../../store';
import { useActions, useApp } from '../../../store/context';
import { presetFor } from '../../../store/slices/presets';
import { CardSlot, SecSlot } from '../../components/CardSlot';
import { Icon } from '../../components/Icon';
import l from '../../components/layout.module.css';
import { Enter } from '../../motion/Enter';
import { NewListModal } from '../lists/NewListModal';
import { FormatPicker } from './FormatPicker';
import s from './QueuePage.module.css';
import { NameModal } from './NameModal';
import { QueueTop } from './QueueTop';
import { ReplaceUrlModal } from './ReplaceUrlModal';
import { SeenModal } from './SeenModal';
import { SyncBar } from './SyncBar';
import { TaskCard } from './TaskCard';

// One selector per array: useShallow compares one level deep, so an object of two fresh arrays would never settle.
const selectActive = (a: AppState) => queueSections(a.tasks, a.order).active;
const selectFinished = (a: AppState) => queueSections(a.tasks, a.order).finished;

const selectRetryable = (a: AppState) => a.order.filter((id) => canRetry(a.tasks[id])).length;

const isEditable = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement);

export function QueuePage() {
  const empty = useApp((a) => a.order.length === 0);
  const picking = useApp((a) => a.picker !== null);
  const creating = useApp((a) => a.newList !== null);
  const hasSeen = useApp((a) => a.seenQueue.length > 0);
  const { addFromText } = useActions();
  // The grid outlives the last card until its exit has played, then the empty state takes over.
  const [showGrid, setShowGrid] = useState(!empty);
  if (!empty && !showGrid) setShowGrid(true);

  // Reads the paste event, not the clipboard API: nothing is read until the user presses Ctrl+V (components.md §4).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!text) return;
      e.preventDefault();
      addFromText(text);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [addFromText]);

  return (
    <>
      <Enter i={0}>
        <QueueTop />
      </Enter>
      <SyncBar />
      {showGrid ? <QueueGrid onDrained={() => setShowGrid(false)} /> : <EmptyQueue />}
      {/* One window at a time. An open picker stays, so a paste cannot drop a half-made pick; then a new list, then seen-before, then names. */}
      {picking ? <FormatPicker /> : creating ? null : hasSeen ? <SeenModal /> : <NameModal />}
      {creating && <NewListModal />}
      <ReplaceUrlModal />
    </>
  );
}

function QueueGrid({ onDrained }: { onDrained: () => void }) {
  const active = useApp(useShallow(selectActive));
  const finished = useApp(useShallow(selectFinished));
  const retryable = useApp(selectRetryable);
  const { clearFinished, retryAllFailed } = useActions();
  const { t } = useT();
  const ids = [...active, ...finished];
  // Fill-in waits for the exit only when a card left in this render (style.md §3).
  const prev = useRef(ids);
  const afterExit = prev.current.some((id) => !ids.includes(id));
  useEffect(() => {
    prev.current = ids;
  });
  // One flat child array: two .map() arrays are reconciled apart, so a card changing section would remount.
  return (
    <div className={l.scroll}>
      <Enter i={1} className={l.grid}>
        <AnimatePresence mode="popLayout" initial={false} onExitComplete={() => ids.length === 0 && onDrained()}>
          <SecSlot key="sec-active" afterExit={afterExit} className={l.sec}>
            {t('queue.active')}<small>{active.length}</small>
            <span className={l.r}>
              <Slots />
            </span>
          </SecSlot>
          {active.map((id) => (
            <CardSlot key={id} afterExit={afterExit}>
              <TaskCard id={id} />
            </CardSlot>
          ))}
          <SecSlot key="sec-finished" afterExit={afterExit} className={l.sec}>
            {t('queue.finished')}<small>{finished.length}</small>
            {finished.length > 0 && (
              <span className={l.r}>
                {retryable > 1 && (
                  <button type="button" className={`${l.link} ${s.again}`} onClick={retryAllFailed}>
                    {t('queue.retryFailed', { count: retryable })}
                  </button>
                )}
                <button type="button" className={l.link} onClick={clearFinished}>
                  {t('queue.clearFinished')}
                </button>
              </span>
            )}
          </SecSlot>
          {finished.map((id) => (
            <CardSlot key={id} afterExit={afterExit}>
              <TaskCard id={id} />
            </CardSlot>
          ))}
        </AnimatePresence>
      </Enter>
    </div>
  );
}

function Slots() {
  const { running, prefetching, live } = useApp((a) => a.counters);
  const limit = useApp((a) => a.settings.downloadLimit);
  const prefetchLimit = useApp((a) => a.settings.prefetchLimit);
  const { t } = useT();
  return t(live > 0 ? 'queue.slotsLive' : 'queue.slots', { running, limit, live, prefetching, prefetchLimit });
}

function EmptyQueue() {
  const { t } = useT();
  const name = useApp((a) => presetFor(a, a.settings.queuePresetId).name);
  return (
    <div className={l.qempty}>
      <div className={l.ic}>
        <Icon name="download" />
      </div>
      <b>{t('queue.emptyTitle')}</b>
      <div>
        <Trans k="queue.emptyPaste" values={{ preset: name }} components={{ k: <span className={s.kbd} /> }} />
        <br />
        {t('queue.emptyPick')}
      </div>
    </div>
  );
}
