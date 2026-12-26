import { useCallback, useState } from 'react';
import { SCENES } from '../../../core/args/presets';
import { type Kind, type Qual, kindOfPreset, pillsOf, presetFromPill } from '../../../core/queue';
import { Trans, useT } from '../../../i18n/react';
import { msg } from '../../../shared/msg';
import { useActions, useApp } from '../../../store/context';
import { presetFor } from '../../../store/slices/presets';
import { Button, Toggle } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Menu, type MenuEntry } from '../../components/Menu';
import { presetEntries } from '../../components/presetEntries';
import s from './QueuePage.module.css';

const KINDS: readonly [Kind, 'music' | 'film'][] = [['music', 'music'], ['video', 'film']];
const QUALS: readonly Qual[] = ['compat', 'best'];

export function QueueTop() {
  const draft = useApp((a) => a.draftUrl);
  const { setDraft, submitDraft } = useActions();
  const { t } = useT();
  return (
    <div className={s.top}>
      <div className={`glass ${s.bar}`}>
        <Icon name="link" className={s.linkIco} />
        <input
          aria-label={t('queue.link')}
          placeholder={t('queue.placeholder')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submitDraft();
          }}
        />
        <PresetPills />
        <Button variant="go" disabled={!draft.trim()} onClick={submitDraft}>
          {t('queue.go')}
          <Icon name="arrow" />
        </Button>
      </div>
      <SubBar />
    </div>
  );
}

function PresetPills() {
  const presetId = useApp((a) => a.settings.queuePresetId);
  const base = useApp((a) => presetFor(a, presetId).base);
  const { updateSettings } = useActions();
  const { t } = useT();
  const lit = pillsOf(presetId);
  const pick = (p: { kind: Kind } | { qual: Qual }) =>
    void updateSettings({ queuePresetId: presetFromPill(presetId, base, p) });
  return (
    <>
      <div className={s.pills} role="radiogroup" aria-label={t('queue.kind')}>
        {KINDS.map(([k, icon]) => (
          <button key={k} type="button" role="radio" aria-checked={lit?.kind === k} className={lit?.kind === k ? s.on : undefined} onClick={() => pick({ kind: k })}>
            <Icon name={icon} />
            {t(`common.${k}`)}
          </button>
        ))}
      </div>
      <div className={s.pills} role="radiogroup" aria-label={t('queue.quality')}>
        {QUALS.map((q) => (
          <button key={q} type="button" role="radio" aria-checked={lit?.qual === q} className={lit?.qual === q ? s.on : undefined} onClick={() => pick({ qual: q })}>
            {t(`queue.${q}`)}
          </button>
        ))}
      </div>
    </>
  );
}

function SubBar() {
  const presetId = useApp((a) => a.settings.queuePresetId);
  const pickFirst = useApp((a) => a.settings.pickFirst);
  const { openSheet, updateSettings, showToast } = useActions();
  const { t } = useT();
  const togglePickFirst = (on: boolean) => {
    void updateSettings({ pickFirst: on });
    showToast(msg(on ? 'queue.pickFirstOn' : 'queue.pickFirstOff'));
  };
  const preset = useApp((a) => presetFor(a, presetId));
  return (
    <div className={s.subbar}>
      <span className={s.pdesc}>
        <Trans
          k="queue.presetLine"
          values={{ desc: SCENES[preset.base].desc, folder: msg(`common.${kindOfPreset(preset.base)}`) }}
          components={{ picker: <PresetPicker /> }}
        />
      </span>
      <span className={s.pickFirst}>
        <Toggle label={t('queue.pickFirst')} text on={pickFirst} onChange={togglePickFirst} />
      </span>
      <button type="button" className={`glass ${s.pill}`} onClick={() => openSheet({ kind: 'queue' })}>
        <Icon name="code" />
        {t('common.command')}
      </button>
    </div>
  );
}

function PresetPicker() {
  const presetId = useApp((a) => a.settings.queuePresetId);
  const { updateSettings, setView } = useActions();
  const { t, tr } = useT();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const current = useApp((a) => presetFor(a, presetId));
  const mine = useApp((a) => a.myPresets);
  const entries: MenuEntry[] = [
    { heading: t('common.builtin') },
    ...presetEntries(mine, current.id, (id) => void updateSettings({ queuePresetId: id }), true),
    'sep',
    { label: t('queue.managePresets'), onSelect: () => setView('presets') },
  ];
  return (
    <span className={s.ddwrap}>
      <button type="button" className={s.ddbtn} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {tr(current.name)}
        <Icon name="down" />
      </button>
      {open && <Menu label={t('queue.choosePreset')} entries={entries} onClose={close} width={250} />}
    </span>
  );
}
