import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BUILTIN_PRESETS } from '../../../core/args/presets';
import { type NewListDraft, validateNewList } from '../../../core/listSync';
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
  const from = useApp((a) => a.newList);
  const [d, setD] = useState<NewListDraft>({ ...BLANK, ...from?.draft });
  // The name of a pasted playlist arrives after the window opened; what the user typed meanwhile wins.
  const given = from?.draft.name;
  const [seen, setSeen] = useState(given);
  if (given !== seen) {
    setSeen(given);
    if (given && d.name === '') setD({ ...d, name: given });
  }
  const over = useApp((a) => a.picker !== null);
  const [failed, setFailed] = useState<string | null>(null);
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
  const preview = paths && previewListCommands({ id: '<列表 id>', outputDir: v.dir, redownloadNext: false }, preset, v.urls[0] ? { id: '', url: v.urls[0] } : null, paths);

  return (
    <Modal
      title="新建列表"
      level={over ? 1 : 0}
      sub="一个列表记录一组频道，同步时只下载还没下过的视频"
      width={560}
      onClose={closeNewList}
      foot={
        <>
          <span className={s.failed} role={failed ? 'alert' : undefined}>
            {failed}
          </span>
          <Button variant="soft" onClick={closeNewList}>
            取消
          </Button>
          <Button disabled={v.problem !== null || saving} onClick={create}>
            创建
          </Button>
        </>
      }
    >
      <div className={f.fm}>
        <label htmlFor="nl-name">名字</label>
        <div>
          <input
            id="nl-name"
            className={f.fi}
            autoFocus
            autoComplete="off"
            placeholder={from?.naming ? '正在读取播放列表的名字…' : '例如：动画短片'}
            value={d.name}
            onChange={(e) => patch({ name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) create();
            }}
          />
          {nameTaken && <div className={`${f.fh} ${f.err}`}>{v.problem}</div>}
        </div>
        <label htmlFor="nl-preset">预设</label>
        <div>
          <select id="nl-preset" className={f.fi} value={d.presetId} onChange={(e) => patch({ presetId: e.target.value })}>
            <optgroup label="内置">
              {BUILTIN_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
            {mine.length > 0 && (
              <optgroup label="我的">
                {mine.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <label htmlFor="nl-dir">保存到</label>
        <div>
          <div className={f.frow}>
            <input id="nl-dir" className={`${f.fi} ${s.mono}`} value={v.dir} onChange={(e) => patch({ dir: e.target.value, dirTouched: true })} />
            <Button variant="soft" onClick={() => void pick()}>
              <Icon name="folder" />
              选择
            </Button>
          </div>
          {badDir ? (
            <div className={`${f.fh} ${f.err}`}>{v.problem}</div>
          ) : (
            <div className={f.fh}>
              按 <code>{'<上传者>\\<标题> [<id>]'}</code> 存放，archive 在 <code>{'archives\\<列表 id>.txt'}</code>
            </div>
          )}
        </div>
        <label htmlFor="nl-urls">频道</label>
        <div>
          <textarea
            id="nl-urls"
            className={`${f.fi} ${s.urls}`}
            placeholder="每行一个频道或播放列表链接，可以留空，之后再加"
            value={d.urls}
            onChange={(e) => patch({ urls: e.target.value })}
          />
          {(v.urls.length > 0 || v.ignored > 0) && (
            <div className={f.fh}>
              {v.urls.length > 0 && `${v.urls.length} 个频道，创建后会先检查各有多少个视频`}
              {v.urls.length > 0 && v.ignored > 0 && ' · '}
              {v.ignored > 0 && <span className={f.err}>忽略 {v.ignored} 行不是 http(s) 链接的内容</span>}
            </div>
          )}
        </div>
      </div>
      {preview && paths && (
        <div className={f.cmd}>
          <div>同步时每个频道跑的命令</div>
          <CommandCode tool="yt-dlp" segments={preview.sync} bin={paths.bin} list className={s.nlcode} />
        </div>
      )}
    </Modal>
  );
}
