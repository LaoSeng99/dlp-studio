import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { maskQuery } from '../../../core/args/display';
import { defaultStem, extOfPreset, kindOfPreset } from '../../../core/queue';
import { sanitizeName, urlHash8 } from '../../../core/urls';
import { useActions, useApp } from '../../../store/context';
import { presetFor } from '../../../store/slices/queue';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import f from '../../components/Modal.module.css';
import s from './QueuePage.module.css';

/** round5 K1: one direct link at a time. Closing it drops the task (round6 N1). */
export function NameModal() {
  const id = useApp((a) => a.naming[0]);
  return id ? <NameForm key={id} id={id} /> : null;
}

function NameForm({ id }: { id: string }) {
  const t = useApp((a) => a.tasks[id]);
  const left = useApp((a) => a.naming.length - 1);
  const taken = useApp(useShallow((a) => Object.values(a.tasks).filter((x) => x.id !== id && x.outputName).map((x) => x.outputName!.toLowerCase())));
  const { nameTask, nameAllDefault, cancel } = useActions();
  const [value, setValue] = useState('');
  if (!t) return null;

  const base = presetFor(t.presetId).base;
  const ext = t.pickFirst ? null : extOfPreset(base);
  const dir = kindOfPreset(base) === 'music' ? '音乐' : '视频';
  const file = (stem: string) => (ext ? `${stem}.${ext}` : `${stem}.<${t.pickFirst ? '由规格决定' : '原格式'}>`);
  const name = sanitizeName(value);
  const fallback = file(defaultStem(t, urlHash8(t.url)));
  const clash = name !== '' && taken.includes(name.toLowerCase());
  const useDefault = () => nameTask(id, '');
  const start = () => nameTask(id, value);
  const drop = () => cancel(id);

  return (
    <Modal
      title="给这个文件起个名字"
      sub="直链没有像样的标题，开始下载以后就不能再改了"
      width={480}
      onClose={drop}
      foot={
        <>
          <Button variant="ghost" onClick={drop}>
            不下载
          </Button>
          <span className={s.grow} />
          {left > 0 && (
            <Button variant="soft" onClick={nameAllDefault}>
              全部用默认名
            </Button>
          )}
          <Button variant="soft" onClick={useDefault}>
            用默认名
          </Button>
          <Button onClick={start}>
            <Icon name="arrow" />
            {t.pickFirst ? '下一步' : '开始下载'}
          </Button>
        </>
      }
    >
      <div className={s.src} title={t.url}>
        {maskQuery(t.url)}
      </div>
      <input
        className={f.fi}
        style={{ marginTop: 12 }}
        aria-label="文件名"
        autoFocus
        placeholder={t.meta.title ?? defaultStem(t, '').replace(/-$/, '')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') start();
        }}
      />
      {name ? (
        <>
          <div className={f.fh}>
            保存为 <code>{dir}\{file(name)}</code> · 扩展名由{t.pickFirst ? '规格' : '预设'}决定
          </div>
          {clash ? (
            <div className={`${f.fh} ${f.err}`}>队列里已经有一个任务叫这个名字，两个会写进同一个文件</div>
          ) : (
            <div className={f.fh}>
              不填就用 <code>{fallback}</code>，带上链接的指纹，不会撞名
            </div>
          )}
        </>
      ) : (
        <div className={f.fh}>
          保存为 <code>{dir}\{fallback}</code>，带上链接的指纹，不会撞名
        </div>
      )}
      {left > 0 && (
        <div className={`${f.fh} ${s.more}`} style={{ marginTop: 10 }}>
          <Icon name="clock" />
          还有 {left} 个直链等着命名
        </div>
      )}
    </Modal>
  );
}
