import { useCallback, useState } from 'react';
import { SCENES } from '../../../core/args/presets';
import { type Kind, type Qual, kindOfPreset, pillsOf, presetFromPill } from '../../../core/queue';
import { useActions, useApp } from '../../../store/context';
import { presetFor } from '../../../store/slices/presets';
import { Button, Toggle } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Menu, type MenuEntry } from '../../components/Menu';
import { presetEntries } from '../../components/presetEntries';
import s from './QueuePage.module.css';

const KINDS: readonly [Kind, string, 'music' | 'film'][] = [['music', '音乐', 'music'], ['video', '视频', 'film']];
const QUALS: readonly [Qual, string][] = [['compat', '车机兼容'], ['best', '最高规格']];

export function QueueTop() {
  const draft = useApp((a) => a.draftUrl);
  const { setDraft, submitDraft } = useActions();
  return (
    <div className={s.top}>
      <div className={`glass ${s.bar}`}>
        <Icon name="link" className={s.linkIco} />
        <input
          aria-label="链接"
          placeholder="粘贴链接，或在任意位置按 Ctrl+V"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submitDraft();
          }}
        />
        <PresetPills />
        <Button variant="go" disabled={!draft.trim()} onClick={submitDraft}>
          下载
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
  const lit = pillsOf(presetId);
  const pick = (p: { kind: Kind } | { qual: Qual }) =>
    void updateSettings({ queuePresetId: presetFromPill(presetId, base, p) });
  return (
    <>
      <div className={s.pills} role="radiogroup" aria-label="种类">
        {KINDS.map(([k, text, icon]) => (
          <button key={k} type="button" role="radio" aria-checked={lit?.kind === k} className={lit?.kind === k ? s.on : undefined} onClick={() => pick({ kind: k })}>
            <Icon name={icon} />
            {text}
          </button>
        ))}
      </div>
      <div className={s.pills} role="radiogroup" aria-label="规格">
        {QUALS.map(([q, text]) => (
          <button key={q} type="button" role="radio" aria-checked={lit?.qual === q} className={lit?.qual === q ? s.on : undefined} onClick={() => pick({ qual: q })}>
            {text}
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
  const togglePickFirst = (on: boolean) => {
    void updateSettings({ pickFirst: on });
    showToast(on ? '之后粘贴的链接会先等你选规格，不会自动开始' : '恢复粘贴即下载');
  };
  const preset = useApp((a) => presetFor(a, presetId));
  return (
    <div className={s.subbar}>
      <span className={s.pdesc}>
        预设 <PresetPicker /> {SCENES[preset.base].desc} · 保存到 <b>{kindOfPreset(preset.base) === 'music' ? '音乐' : '视频'}</b>
      </span>
      <span className={s.pickFirst}>
        <Toggle label="粘贴后先选规格" text on={pickFirst} onChange={togglePickFirst} />
      </span>
      <button type="button" className={`glass ${s.pill}`} onClick={() => openSheet({ kind: 'queue' })}>
        <Icon name="code" />
        命令
      </button>
    </div>
  );
}

function PresetPicker() {
  const presetId = useApp((a) => a.settings.queuePresetId);
  const { updateSettings, setView } = useActions();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const current = useApp((a) => presetFor(a, presetId));
  const mine = useApp((a) => a.myPresets);
  const entries: MenuEntry[] = [
    { heading: '内置' },
    ...presetEntries(mine, current.id, (id) => void updateSettings({ queuePresetId: id }), true),
    'sep',
    { label: '管理预设…', onSelect: () => setView('presets') },
  ];
  return (
    <span className={s.ddwrap}>
      <button type="button" className={s.ddbtn} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {current.name}
        <Icon name="down" />
      </button>
      {open && <Menu label="选择预设" entries={entries} onClose={close} width={250} />}
    </span>
  );
}
