import { useCallback, useState } from 'react';
import { aggregateList } from '../../../core/listSync';
import { Trans, useT } from '../../../i18n/react';
import { msg } from '../../../shared/msg';
import { useActions, useApp } from '../../../store/context';
import type { ListRow } from '../../../store/slices/lists';
import { presetFor } from '../../../store/slices/presets';
import { Ago } from '../../components/Ago';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Menu, type MenuEntry } from '../../components/Menu';
import { presetEntries } from '../../components/presetEntries';
import { RenameBox } from '../../components/RenameBox';
import s from './ListsPage.module.css';

/** Videos of this list's channels that its archive holds; null while no channel could be counted. */
const useRecorded = (id: string) =>
  useApp((a) => {
    const known = (a.channelIds[id] ?? []).map((ch) => a.channels[ch].recorded).filter((n) => n !== null);
    return known.length > 0 ? known.reduce((x, y) => x + y, 0) : null;
  });

/** `onDelete` asks at page level: a modal inside `.glass` is laid out against it, as backdrop-filter contains fixed children. */
export function ListHead({ list, onDelete }: { list: ListRow; onDelete(): void }) {
  const { t } = useT();
  const ids = useApp((a) => a.channelIds[list.id]);
  const busy = useApp((a) => aggregateList(a.channelIds[list.id] ?? [], a.runs).busy);
  const recorded = useRecorded(list.id);
  const { checkChannels, syncChannels, setRedownload, renameList, openSheet } = useActions();
  const [renaming, setRenaming] = useState(false);
  const idle = busy || ids.length === 0;
  const archive = `archives\\${list.id}.txt`;
  const target = `${list.outputDir}\\${t('command.pathPlaceholder')}`;
  return (
    <div className={`glass ${s.head}`}>
      <div className={s.headL}>
        {renaming ? (
          <RenameBox label={t('lists.name')} name={list.name} save={(n) => renameList(list.id, n)} onDone={() => setRenaming(false)}>
            <PresetChip id={list.presetId} />
          </RenameBox>
        ) : (
          <h2>
            <span title={list.name}>{list.name}</span>
            <PresetChip id={list.presetId} />
          </h2>
        )}
        <div className={s.meta}>
          <span title={target}>
            <Trans k="lists.savedTo" values={{ path: target }} />
          </span>
          <span>
            <Trans
              k="lists.archiveLine"
              values={{ n: recorded ?? '—', file: archive.replace(/^(.{19}).*(?=\.txt$)/, '$1…') }}
              components={{ file: <code title={archive} />, ago: <Ago at={list.lastSyncedAt} /> }}
            />
          </span>
        </div>
      </div>
      <div className={s.act}>
        <div className={s.btns}>
          <Button variant="soft" onClick={() => openSheet({ kind: 'list', id: list.id })}>
            <Icon name="code" />
            {t('common.command')}
          </Button>
          <Button variant="soft" disabled={idle} onClick={() => checkChannels(ids)}>
            {t('lists.checkAll')}
          </Button>
          <Button disabled={idle} onClick={() => syncChannels(ids)}>
            <Icon name="retry" />
            {t('lists.syncAll')}
          </Button>
          <ListMore list={list} onRename={() => setRenaming(true)} onDelete={onDelete} />
        </div>
        <button type="button" role="checkbox" aria-checked={list.redownloadNext} className={s.chk} onClick={() => setRedownload(list.id, !list.redownloadNext)}>
          <i>
            <Icon name="check" />
          </i>
          {t('lists.redownload')}
        </button>
      </div>
    </div>
  );
}

function PresetChip({ id }: { id: string }) {
  const { tr } = useT();
  return <span className={s.chip}>{tr(useApp((a) => presetFor(a, id).name))}</span>;
}

/** round3 B1; "Change preset…" swaps the same menu for the presets (round8 P1). */
function ListMore({ list, onRename, onDelete }: { list: ListRow; onRename(): void; onDelete(): void }) {
  const { pickFolder, setListDir, setListPreset, showToast } = useActions();
  const { t } = useT();
  const mine = useApp((a) => a.myPresets);
  const presetId = useApp((a) => presetFor(a, list.presetId).id);
  const [at, setAt] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState<'more' | 'preset' | null>(null);
  const close = useCallback(() => setOpen(null), []);

  const pickDir = async () => {
    const dir = await pickFolder(list.outputDir);
    if (!dir || dir === list.outputDir) return;
    setListDir(list.id, dir);
    showToast(msg('lists.dirChanged'));
  };
  const more: MenuEntry[] = [
    { label: t('lists.rename'), onSelect: onRename },
    { label: t('lists.changeDir'), sub: t('lists.changeDirSub'), onSelect: () => void pickDir() },
    { label: t('lists.changePreset'), onSelect: () => setOpen('preset') },
    'sep',
    { label: t('lists.delete'), sub: t('lists.deleteMenuSub'), danger: true, onSelect: onDelete },
  ];
  const presets: MenuEntry[] = [
    { heading: t('lists.changePresetSub') },
    ...presetEntries(mine, presetId, (id) => void setListPreset(list.id, id)),
  ];
  return (
    <>
      <Button
        variant="soft"
        className={s.round}
        aria-label={t('lists.moreActions')}
        title={t('common.more')}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        onClick={(e) => {
          setAt(e.currentTarget);
          setOpen(open ? null : 'more');
        }}
      >
        <Icon name="more" />
      </Button>
      {at && open === 'more' && <Menu key="more" label={t('lists.actions')} anchor={at} width={250} entries={more} onClose={close} />}
      {at && open === 'preset' && <Menu key="preset" label={t('lists.changePresetLabel')} anchor={at} width={270} entries={presets} onClose={close} />}
    </>
  );
}
