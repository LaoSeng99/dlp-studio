import { useCallback, useState } from 'react';
import { aggregateList } from '../../../core/listSync';
import { useActions, useApp } from '../../../store/context';
import type { ListRow } from '../../../store/slices/lists';
import { presetFor } from '../../../store/slices/presets';
import { Ago } from '../../components/Ago';
import c from '../../components/Card.module.css';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Menu, type MenuEntry } from '../../components/Menu';
import { presetEntries } from '../../components/presetEntries';
import s from './ListsPage.module.css';

/** Videos of this list's channels that its archive holds; null while no channel could be counted. */
const useRecorded = (id: string) =>
  useApp((a) => {
    const known = (a.channelIds[id] ?? []).map((ch) => a.channels[ch].recorded).filter((n) => n !== null);
    return known.length > 0 ? known.reduce((x, y) => x + y, 0) : null;
  });

/** `onDelete` asks at page level: a modal inside `.glass` is laid out against it, as backdrop-filter contains fixed children. */
export function ListHead({ list, onDelete }: { list: ListRow; onDelete(): void }) {
  const ids = useApp((a) => a.channelIds[list.id]);
  const busy = useApp((a) => aggregateList(a.channelIds[list.id] ?? [], a.runs).busy);
  const recorded = useRecorded(list.id);
  const { checkChannels, syncChannels, setRedownload, openSheet } = useActions();
  const [renaming, setRenaming] = useState(false);
  const idle = busy || ids.length === 0;
  const archive = `archives\\${list.id}.txt`;
  const target = `${list.outputDir}\\<上传者>\\<标题> [<id>]`;
  return (
    <div className={`glass ${s.head}`}>
      <div className={s.headL}>
        {renaming ? <Rename list={list} onDone={() => setRenaming(false)} /> : (
          <h2>
            <span title={list.name}>{list.name}</span>
            <PresetChip id={list.presetId} />
          </h2>
        )}
        <div className={s.meta}>
          <span title={target}>
            保存到 <code>{target}</code>
          </span>
          <span>
            archive 已记录 <b>{recorded ?? '—'}</b> 个视频 · <code title={archive}>{archive.replace(/^(.{19}).*(?=\.txt$)/, '$1…')}</code> · 上次同步 <Ago at={list.lastSyncedAt} />
          </span>
        </div>
      </div>
      <div className={s.act}>
        <div className={s.btns}>
          <Button variant="soft" onClick={() => openSheet({ kind: 'list', id: list.id })}>
            <Icon name="code" />
            命令
          </Button>
          <Button variant="soft" disabled={idle} onClick={() => checkChannels(ids)}>
            检查更新
          </Button>
          <Button disabled={idle} onClick={() => syncChannels(ids)}>
            <Icon name="retry" />
            同步全部
          </Button>
          <ListMore list={list} onRename={() => setRenaming(true)} onDelete={onDelete} />
        </div>
        <button type="button" role="checkbox" aria-checked={list.redownloadNext} className={s.chk} onClick={() => setRedownload(list.id, !list.redownloadNext)}>
          <i>
            <Icon name="check" />
          </i>
          重新下载（忽略 archive，只对下一次同步有效）
        </button>
      </div>
    </div>
  );
}

const PresetChip = ({ id }: { id: string }) => <span className={s.chip}>{useApp((a) => presetFor(a, id).name)}</span>;

/** round8 R1: Enter or ✓ saves, Esc or ✕ gives up; a taken name keeps it open. */
function Rename({ list, onDone }: { list: ListRow; onDone(): void }) {
  const { renameList } = useActions();
  const [name, setName] = useState(list.name);
  const [problem, setProblem] = useState<string | null>(null);
  const save = () => {
    const p = renameList(list.id, name);
    if (p) setProblem(p);
    else onDone();
  };
  return (
    <>
      <h2>
        <span className={s.ren}>
          <input
            aria-label="列表名字"
            aria-invalid={problem !== null}
            autoFocus
            value={name}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setName(e.target.value);
              setProblem(null);
            }}
            onKeyDown={(e) => {
              // An IME confirms its candidate with Enter too.
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) save();
              else if (e.key === 'Escape' && !e.nativeEvent.isComposing) onDone();
            }}
          />
          <button type="button" className={c.cb} aria-label="保存" title="保存" onClick={save}>
            <Icon name="check" />
          </button>
          <button type="button" className={c.cb} aria-label="放弃" title="放弃" onClick={onDone}>
            <Icon name="x" />
          </button>
        </span>
        <PresetChip id={list.presetId} />
      </h2>
      {problem && (
        <div className={s.renErr} role="alert">
          {problem}
        </div>
      )}
    </>
  );
}

/** round3 B1; 「改预设…」 swaps the same menu for the presets (round8 P1). */
function ListMore({ list, onRename, onDelete }: { list: ListRow; onRename(): void; onDelete(): void }) {
  const { pickFolder, setListDir, setListPreset, showToast } = useActions();
  const mine = useApp((a) => a.myPresets);
  const presetId = useApp((a) => presetFor(a, list.presetId).id);
  const [at, setAt] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState<'more' | 'preset' | null>(null);
  const close = useCallback(() => setOpen(null), []);

  const pickDir = async () => {
    const dir = await pickFolder(list.outputDir);
    if (!dir || dir === list.outputDir) return;
    setListDir(list.id, dir);
    showToast('之后下载的文件会放到新位置');
  };
  const more: MenuEntry[] = [
    { label: '重命名…', onSelect: onRename },
    { label: '改保存位置…', sub: '只影响之后下载的文件', onSelect: () => void pickDir() },
    { label: '改预设…', onSelect: () => setOpen('preset') },
    'sep',
    { label: '删除列表', sub: '只删列表记录和 archive，已下载的文件不动', danger: true, onSelect: onDelete },
  ];
  const presets: MenuEntry[] = [
    { heading: '只影响之后下载的视频，下过的不会重下' },
    ...presetEntries(mine, presetId, (id) => void setListPreset(list.id, id)),
  ];
  return (
    <>
      <Button
        variant="soft"
        className={s.round}
        aria-label="列表的更多操作"
        title="更多"
        aria-haspopup="menu"
        aria-expanded={open !== null}
        onClick={(e) => {
          setAt(e.currentTarget);
          setOpen(open ? null : 'more');
        }}
      >
        <Icon name="more" />
      </Button>
      {at && open === 'more' && <Menu key="more" label="列表操作" anchor={at} width={250} entries={more} onClose={close} />}
      {at && open === 'preset' && <Menu key="preset" label="改预设" anchor={at} width={270} entries={presets} onClose={close} />}
    </>
  );
}
