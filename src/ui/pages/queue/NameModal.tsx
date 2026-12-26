import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { maskQuery } from '../../../core/args/display';
import { baseOf, defaultStem, extOfPreset, kindOfPreset } from '../../../core/queue';
import { sanitizeName, urlHash8 } from '../../../core/urls';
import { Trans, useT } from '../../../i18n/react';
import { useActions, useApp } from '../../../store/context';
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
  const { t: tx } = useT();
  const t = useApp((a) => a.tasks[id]);
  const left = useApp((a) => a.naming.length - 1);
  const taken = useApp(useShallow((a) => Object.values(a.tasks).filter((x) => x.id !== id && x.outputName).map((x) => x.outputName!.toLowerCase())));
  const { nameTask, nameAllDefault, cancel } = useActions();
  const [value, setValue] = useState('');
  if (!t) return null;

  const base = baseOf(t);
  const ext = t.pickFirst ? null : extOfPreset(base);
  const dir = tx(`common.${kindOfPreset(base)}`);
  const file = (stem: string) => (ext ? `${stem}.${ext}` : `${stem}.<${tx(t.pickFirst ? 'name.extByFormat' : 'name.extOriginal')}>`);
  const name = sanitizeName(value);
  const fallback = file(defaultStem(t, urlHash8(t.url)));
  const clash = name !== '' && taken.includes(name.toLowerCase());
  const useDefault = () => nameTask(id, '');
  const start = () => nameTask(id, value);
  const drop = () => cancel(id);

  return (
    <Modal
      title={tx('name.title')}
      sub={tx('name.sub')}
      width={480}
      onClose={drop}
      foot={
        <>
          <Button variant="ghost" onClick={drop}>
            {tx('name.drop')}
          </Button>
          <span className={s.grow} />
          {left > 0 && (
            <Button variant="soft" onClick={nameAllDefault}>
              {tx('name.allDefault')}
            </Button>
          )}
          <Button variant="soft" onClick={useDefault}>
            {tx('name.useDefault')}
          </Button>
          <Button onClick={start}>
            <Icon name="arrow" />
            {tx(t.pickFirst ? 'name.next' : 'name.start')}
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
        aria-label={tx('name.fileName')}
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
            <Trans k={t.pickFirst ? 'name.savedAsByFormat' : 'name.savedAsByPreset'} values={{ path: `${dir}\\${file(name)}` }} />
          </div>
          {clash ? (
            <div className={`${f.fh} ${f.err}`}>{tx('name.clash')}</div>
          ) : (
            <div className={f.fh}>
              <Trans k="name.blankHint" values={{ name: fallback }} />
            </div>
          )}
        </>
      ) : (
        <div className={f.fh}>
          <Trans k="name.defaultHint" values={{ path: `${dir}\\${fallback}` }} />
        </div>
      )}
      {left > 0 && (
        <div className={`${f.fh} ${s.more}`} style={{ marginTop: 10 }}>
          <Icon name="clock" />
          {tx('name.more', { count: left })}
        </div>
      )}
    </Modal>
  );
}
