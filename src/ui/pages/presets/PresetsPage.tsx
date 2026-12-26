import { type ReactNode, useMemo, useState } from 'react';
import { psQuote } from '../../../core/args/display';
import { BUILTIN_PRESETS, SCENES } from '../../../core/args/presets';
import type { Preset, PresetOptions, SceneId } from '../../../core/args/types';
import { FRAGMENTS, IMPERSONATE_CHOICES, OUTPUT_TEMPLATES, readLimitRate, readSubLangs, SPONSOR_CHOICES } from '../../../core/presetOptions';
import { kindOfPreset } from '../../../core/queue';
import { useT } from '../../../i18n/react';
import { type Msg, msg } from '../../../shared/msg';
import { useActions, useApp } from '../../../store/context';
import { presetFor } from '../../../store/slices/presets';
import { previewSegments } from '../../../store/slices/queue';
import c from '../../components/Card.module.css';
import { CommandCode } from '../../components/CommandCode';
import { ConfirmModal } from '../../components/ConfirmModal';
import { Button, OptRow, Stepper, Toggle } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { RenameBox } from '../../components/RenameBox';
import { Enter } from '../../motion/Enter';
import s from './PresetsPage.module.css';

/** mock hybrid.html `renderPresets`, with the format as radio rows (round3 C1). Opens on the queue's preset. */
export function PresetsPage() {
  const inUse = useApp((a) => a.settings.queuePresetId);
  const [id, setId] = useState(inUse);
  const [deleting, setDeleting] = useState(false);
  const preset = useApp((a) => presetFor(a, id));
  return (
    <>
      <div className={s.pg}>
        <Enter i={0} className={s.list}>
          <Presets current={preset.id} onPick={setId} />
        </Enter>
        <Enter i={1} className={`glass ${s.editor}`}>
          <Editor key={preset.id} p={preset} onCopied={setId} onDelete={() => setDeleting(true)} />
        </Enter>
      </div>
      {deleting && !preset.builtin && <DeletePreset p={preset} onClose={() => setDeleting(false)} onGone={() => setId(preset.base)} />}
    </>
  );
}

function Presets({ current, onPick }: { current: string; onPick(id: string): void }) {
  const { t, tr } = useT();
  const mine = useApp((a) => a.myPresets);
  const row = (p: Preset) => (
    <button key={p.id} type="button" aria-pressed={p.id === current} className={p.id === current ? `${s.pli} ${s.on}` : s.pli} onClick={() => onPick(p.id)}>
      <b title={tr(p.name)}>{tr(p.name)}</b>
      <small>{tr(p.builtin ? SCENES[p.base].desc : msg('presets.basedOn', { name: SCENES[p.base].name }))}</small>
    </button>
  );
  return (
    <>
      <div className={s.h}>{t('common.builtin')}</div>
      {BUILTIN_PRESETS.map(row)}
      <div className={s.h}>{t('common.mine')}</div>
      {mine.length > 0 ? mine.map(row) : <div className={s.none}>{t('presets.none')}</div>}
    </>
  );
}

function Editor({ p, onCopied, onDelete }: { p: Preset; onCopied(id: string): void; onDelete(): void }) {
  const { copyPreset, renamePreset, setPresetBase } = useActions();
  const { t, tr } = useT();
  const [renaming, setRenaming] = useState(false);
  const name = tr(p.name);
  return (
    <>
      <div className={s.head}>
        <div className={s.title}>
          {renaming ? (
            <RenameBox label={t('presets.name')} name={name} save={(n) => renamePreset(p.id, n)} onDone={() => setRenaming(false)} />
          ) : (
            <h2>
              <span title={name}>{name}</span>
              {!p.builtin && (
                <button type="button" className={c.cb} aria-label={t('common.rename')} title={t('common.rename')} onClick={() => setRenaming(true)}>
                  <Icon name="edit" />
                </button>
              )}
            </h2>
          )}
        </div>
        {p.builtin ? (
          <Button onClick={() => onCopied(copyPreset(p.id))}>{t('presets.copy')}</Button>
        ) : (
          <Button variant="soft" onClick={onDelete}>
            {t('common.delete')}
          </Button>
        )}
      </div>
      {p.builtin && (
        <div className={s.ro}>
          <Icon name="clock" />
          {t('presets.readOnly')}
        </div>
      )}
      <div className={s.body}>
        <fieldset disabled={p.builtin} className={s.fields}>
          <Group title={t('presets.format')}>
            <div role="radiogroup" aria-label={t('presets.format')}>
              {BUILTIN_PRESETS.map((b) => (
                <BaseRow key={b.id} base={b.base} on={p.base === b.base} onPick={() => setPresetBase(p.id, b.base)} />
              ))}
            </div>
          </Group>
          <Options p={p} />
        </fieldset>
      </div>
      <PresetCommand p={p} />
    </>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className={s.grp}>
    <h4>{title}</h4>
    {children}
  </section>
);

function BaseRow({ base, on, onPick }: { base: SceneId; on: boolean; onPick(): void }) {
  const { tr } = useT();
  const { name, desc, args } = SCENES[base];
  const flags = args.map(psQuote).join(' ');
  return (
    <button type="button" role="radio" aria-checked={on} className={s.pick} onClick={onPick}>
      <span className={s.rd} />
      <span className={s.ol}>
        <b>{tr(name)}</b>
        <span>{tr(desc)}</span>
      </span>
      <Flag on={on} plain title={flags}>
        {flags}
      </Flag>
    </button>
  );
}

/** The arg a row stands for; struck through while it is off, unless `plain`. */
const Flag = ({ on, plain, title, children }: { on: boolean; plain?: boolean; title?: string; children: ReactNode }) => (
  <code className={[s.flag, on ? '' : plain ? s.dim : s.off].filter(Boolean).join(' ')} title={title}>
    {children}
  </code>
);

type BoolKey = { [K in keyof PresetOptions]: PresetOptions[K] extends boolean ? K : never }[keyof PresetOptions];

function Options({ p }: { p: Preset }) {
  const { t, tr } = useT();
  const o = p.opts;
  const limit = useApp((a) => a.settings.downloadLimit);
  const { setPresetOptions } = useActions();
  const set = (patch: Partial<PresetOptions>) => setPresetOptions(p.id, patch);
  const music = kindOfPreset(p.base) === 'music';
  const toggle = (k: BoolKey, label: string, desc: string, flag: string, usable = true) => (
    <OptRow label={label} desc={desc}>
      <Flag on={o[k] && usable}>{flag}</Flag>
      <Toggle label={label} on={o[k] && usable} disabled={p.builtin || !usable} onChange={(on) => set({ [k]: on })} />
    </OptRow>
  );
  const select = (label: string, desc: string, flag: string, on: boolean, value: string, choices: readonly (readonly [string, Msg])[], onChange: (v: string) => void) => (
    <OptRow label={label} desc={desc}>
      <Flag on={on}>{flag}</Flag>
      <select aria-label={label} className={s.in} value={value} onChange={(e) => onChange(e.target.value)}>
        {choices.map(([v, text]) => (
          <option key={v} value={v}>
            {tr(text)}
          </option>
        ))}
      </select>
    </OptRow>
  );
  return (
    <>
      <Group title={t('presets.embed')}>
        {toggle('embedMetadata', t('presets.embedMetadata'), t('presets.embedMetadataDesc'), '--embed-metadata')}
        {toggle('embedThumbnail', t('presets.embedThumbnail'), t('presets.embedThumbnailDesc'), '--embed-thumbnail')}
        {toggle('embedChapters', t('presets.embedChapters'), t('presets.embedChaptersDesc'), '--embed-chapters')}
      </Group>
      <Group title={t('presets.subs')}>
        {toggle('embedSubs', t('presets.embedSubs'), t(music ? 'presets.embedSubsMusic' : 'presets.embedSubsDesc'), '--embed-subs', !music)}
        {o.embedSubs && !music && (
          <>
            <TextRow label={t('presets.subLangs')} desc={t('presets.subLangsDesc')} flag="--sub-langs" on value={o.subLangs} read={readSubLangs} onSave={(subLangs) => set({ subLangs })} />
            {toggle('autoSubs', t('presets.autoSubs'), t('presets.autoSubsDesc'), '--write-auto-subs')}
          </>
        )}
      </Group>
      <Group title={t('presets.processing')}>
        {select(
          t('presets.sponsor'),
          t('presets.sponsorDesc'),
          '--sponsorblock-remove',
          o.sponsorblockRemove !== null,
          o.sponsorblockRemove ?? '',
          [['', msg('presets.sponsorOff')], ...SPONSOR_CHOICES],
          (v) => set({ sponsorblockRemove: v || null }),
        )}
        {toggle('splitChapters', t('presets.splitChapters'), t('presets.splitChaptersDesc'), '--split-chapters')}
        {toggle('hlsUseMpegts', t('presets.mpegts'), t('presets.mpegtsDesc'), '--hls-use-mpegts')}
      </Group>
      <Group title={t('presets.network')}>
        <OptRow label={t('presets.fragments')} desc={t('presets.fragmentsDesc')}>
          <Flag on={o.concurrentFragments > 1}>-N {o.concurrentFragments}</Flag>
          <Stepper label={t('presets.fragments')} value={o.concurrentFragments} {...FRAGMENTS} onChange={(concurrentFragments) => set({ concurrentFragments })} />
        </OptRow>
        <TextRow
          label={t('presets.limitRate')}
          desc={t('presets.limitRateDesc', { limit })}
          flag="--limit-rate"
          on={o.limitRate !== ''}
          placeholder={t('presets.limitRatePlaceholder')}
          value={o.limitRate}
          read={readLimitRate}
          onSave={(limitRate) => set({ limitRate })}
        />
        {select(t('presets.impersonate'), t('presets.impersonateDesc'), '--impersonate', o.impersonate !== null, o.impersonate ?? '', [['', msg('presets.impersonateOff')], ...IMPERSONATE_CHOICES], (v) =>
          set({ impersonate: v || null }),
        )}
        <Later label={t('presets.aria2c')} desc={t('presets.aria2cDesc')} flag="--external-downloader aria2c" />
        <Later label={t('presets.cookies')} desc={t('presets.cookiesDesc')} flag="--cookies-from-browser" />
      </Group>
      <Group title={t('presets.naming')}>
        {select(t('presets.template'), t('presets.templateDesc'), '-o', o.outputTemplate !== OUTPUT_TEMPLATES[0], o.outputTemplate, OUTPUT_TEMPLATES.map((x) => [x, x] as const), (outputTemplate) =>
          set({ outputTemplate }),
        )}
        {toggle('trimTitle', t('presets.trimTitle'), t('presets.trimTitleDesc'), '%(title).200s')}
      </Group>
    </>
  );
}

function Later({ label, desc, flag }: { label: string; desc: string; flag: string }) {
  const { t } = useT();
  return (
    <div className={s.later}>
      <OptRow label={label} desc={desc}>
        <Flag on={false}>{flag}</Flag>
        <span className={s.soon}>{t('presets.later')}</span>
      </OptRow>
    </div>
  );
}

/** Saved on Enter or when it loses focus, and only once `read` accepts it. Esc puts the saved value back. */
function TextRow({ label, desc, flag, on, value, placeholder, read, onSave }: {
  label: string;
  desc: string;
  flag: string;
  on: boolean;
  value: string;
  placeholder?: string;
  read(raw: string): { value: string } | { problem: Msg };
  onSave(v: string): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { tr } = useT();
  const [problem, setProblem] = useState<Msg | null>(null);
  const commit = () => {
    if (draft === null) return;
    const r = read(draft);
    if ('problem' in r) return setProblem(r.problem);
    if (r.value !== value) onSave(r.value);
    setDraft(null);
  };
  return (
    <OptRow label={label} desc={problem ? <span className={s.err} role="alert">{tr(problem)}</span> : desc}>
      <Flag on={on}>{flag}</Flag>
      <input
        type="text"
        aria-label={label}
        aria-invalid={problem !== null}
        className={s.in}
        placeholder={placeholder}
        value={draft ?? value}
        onChange={(e) => {
          setDraft(e.target.value);
          setProblem(null);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            setDraft(null);
            setProblem(null);
          }
        }}
      />
    </OptRow>
  );
}

/** Hard rule 1: the same call as a paste, with `<url>` for the link. */
function PresetCommand({ p }: { p: Preset }) {
  const paths = useApp((a) => a.paths);
  const settings = useApp((a) => a.settings);
  const { t, lang } = useT();
  // `lang`: its placeholders are translated.
  const segments = useMemo(() => previewSegments({ paths, settings, draftUrl: '' }, p), [paths, settings, p, lang]);
  if (!segments || !paths) return null;
  return (
    <section aria-label={t('common.command')}>
      <CommandCode tool="yt-dlp" segments={segments} bin={paths.bin} flash preset={{ liveOnly: p.opts.hlsUseMpegts ? ['--hls-use-mpegts'] : [] }} className={s.cmd} />
    </section>
  );
}

function DeletePreset({ p, onClose, onGone }: { p: Preset; onClose(): void; onGone(): void }) {
  const lists = useApp((a) => Object.values(a.lists).filter((l) => l.presetId === p.id).length);
  const queue = useApp((a) => a.settings.queuePresetId === p.id);
  const { deletePreset } = useActions();
  const { t } = useT();
  const used = lists > 0 ? (queue ? 'presets.deleteUsedByBoth' : 'presets.deleteUsedByLists') : queue ? 'presets.deleteUsedByQueue' : 'presets.deleteUnused';
  return (
    <ConfirmModal
      title={t('presets.deleteTitle', { name: p.name })}
      sub={t(used, { lists: msg('count.lists', { count: lists }), base: SCENES[p.base].name })}
      ok={t('common.delete')}
      danger
      onClose={onClose}
      onOk={() => void deletePreset(p.id).then((gone) => gone && onGone())}
    />
  );
}
