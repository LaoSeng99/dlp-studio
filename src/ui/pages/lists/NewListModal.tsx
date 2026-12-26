import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BUILTIN_PRESETS } from '../../../core/args/presets';
import { type NewListDraft, validateNewList } from '../../../core/listSync';
import { Trans, useT } from '../../../i18n/react';
import type { Msg } from '../../../shared/msg';
import { useActions, useApp } from '../../../store/context';
import { listRoot, previewListCommands } from '../../../store/slices/lists';
import { presetFor } from '../../../store/slices/presets';
import { CommandCode } from '../../components/CommandCode';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import f from '../../components/Modal.module.css';
import s from './ListsPage.module.css';

const BLANK: NewListDraft = { name: '', presetId: 'video-best', dir: '', dirTouched: false, urls: '' };

/** mock `openNewList`. */
export function NewListModal() {
  const { t, tr } = useT();
  const from = useApp((a) => a.newList);
  const [d, setD] = useState<NewListDraft>({ ...BLANK, ...from?.draft });
  // The name of a pasted page arrives after the window opened; what the user typed meanwhile wins.
  const given = from?.draft.name;
  const [seen, setSeen] = useState(given);
  if (given !== seen) {
    setSeen(given);
    if (given && d.name === '') setD({ ...d, name: given });
  }
  const over = useApp((a) => a.picker !== null);
  const [failed, setFailed] = useState<Msg | null>(null);
  const [saving, setSaving] = useState(false);
  const names = useApp(useShallow((a) => a.listOrder.map((id) => a.lists[id].name)));
  const settings = useApp((a) => a.settings);
  const mine = useApp((a) => a.myPresets);
  const preset = useApp((a) => presetFor(a, d.presetId));
  const paths = useApp((a) => a.paths);
  const { closeNewList, createList, pickFolder } = useActions();
  const patch = (p: Partial<NewListDraft>) => {
    setD({ ...d, ...p });
    setFailed(null);
  };

  const v = validateNewList(d, names, listRoot(preset, settings));
  const nameTaken = d.name.trim() !== '' && names.includes(d.name.trim());
  const badDir = d.dirTouched && d.name.trim() !== '' && !nameTaken && v.problem !== null;
  const create = () => {
    if (v.problem || saving) return;
    setSaving(true);
    void createList(d).then(setFailed).finally(() => setSaving(false));
  };
  const pick = async () => {
    const dir = await pickFolder(v.dir || listRoot(preset, settings));
    if (dir) setD((now) => ({ ...now, dir, dirTouched: true }));
  };
  const listId = t('command.listIdPlaceholder');
  const preview = paths && previewListCommands({ id: listId, outputDir: v.dir, redownloadNext: false }, preset, v.urls[0] ? { id: '', url: v.urls[0] } : null, paths);

  return (
    <Modal
      title={t('lists.new')}
      level={over ? 1 : 0}
      sub={t('newList.sub')}
      width={560}
      onClose={closeNewList}
      foot={
        <>
          <span className={s.failed} role={failed ? 'alert' : undefined}>
            {failed && tr(failed)}
          </span>
          <Button variant="soft" onClick={closeNewList}>
            {t('common.cancel')}
          </Button>
          <Button disabled={v.problem !== null || saving} onClick={create}>
            {t('newList.create')}
          </Button>
        </>
      }
    >
      <div className={f.fm}>
        <label htmlFor="nl-name">{t('newList.name')}</label>
        <div>
          <input
            id="nl-name"
            className={f.fi}
            autoFocus
            autoComplete="off"
            placeholder={t(from?.naming ? 'newList.readingName' : 'newList.namePlaceholder')}
            value={d.name}
            onChange={(e) => patch({ name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) create();
            }}
          />
          {nameTaken && v.problem && <div className={`${f.fh} ${f.err}`}>{tr(v.problem)}</div>}
        </div>
        <label htmlFor="nl-preset">{t('newList.preset')}</label>
        <div>
          <select id="nl-preset" className={f.fi} value={d.presetId} onChange={(e) => patch({ presetId: e.target.value })}>
            <optgroup label={t('common.builtin')}>
              {BUILTIN_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {tr(p.name)}
                </option>
              ))}
            </optgroup>
            {mine.length > 0 && (
              <optgroup label={t('common.mine')}>
                {mine.map((p) => (
                  <option key={p.id} value={p.id}>
                    {tr(p.name)}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <label htmlFor="nl-dir">{t('newList.saveTo')}</label>
        <div>
          <div className={f.frow}>
            <input id="nl-dir" className={`${f.fi} ${s.mono}`} value={v.dir} onChange={(e) => patch({ dir: e.target.value, dirTouched: true })} />
            <Button variant="soft" onClick={() => void pick()}>
              <Icon name="folder" />
              {t('newList.choose')}
            </Button>
          </div>
          {badDir && v.problem ? (
            <div className={`${f.fh} ${f.err}`}>{tr(v.problem)}</div>
          ) : (
            <div className={f.fh}>
              <Trans k="newList.layout" values={{ path: t('command.pathPlaceholder'), archive: `archives\\${listId}.txt` }} />
            </div>
          )}
        </div>
        <label htmlFor="nl-urls">{t('newList.channels')}</label>
        <div>
          <textarea
            id="nl-urls"
            className={`${f.fi} ${s.urls}`}
            placeholder={t('newList.urlsPlaceholder')}
            value={d.urls}
            onChange={(e) => patch({ urls: e.target.value })}
          />
          {(v.urls.length > 0 || v.ignored > 0) && (
            <div className={f.fh}>
              {v.urls.length > 0 && t('newList.channelCount', { count: v.urls.length })}
              {v.urls.length > 0 && v.ignored > 0 && ' · '}
              {v.ignored > 0 && <span className={f.err}>{t('newList.ignored', { count: v.ignored })}</span>}
            </div>
          )}
        </div>
      </div>
      {preview && paths && (
        <div className={f.cmd}>
          <div>{t('newList.command')}</div>
          <CommandCode tool="yt-dlp" segments={preview.sync} bin={paths.bin} list className={s.nlcode} />
        </div>
      )}
    </Modal>
  );
}
