import { type ReactNode, useMemo, useState } from 'react';
import { psQuote } from '../../../core/args/display';
import { BUILTIN_PRESETS, SCENES } from '../../../core/args/presets';
import type { Preset, PresetOptions, SceneId } from '../../../core/args/types';
import { FRAGMENTS, IMPERSONATE_CHOICES, OUTPUT_TEMPLATES, readLimitRate, readSubLangs, SPONSOR_CHOICES } from '../../../core/presetOptions';
import { kindOfPreset } from '../../../core/queue';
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
  const mine = useApp((a) => a.myPresets);
  const row = (p: Preset) => (
    <button key={p.id} type="button" aria-pressed={p.id === current} className={p.id === current ? `${s.pli} ${s.on}` : s.pli} onClick={() => onPick(p.id)}>
      <b title={p.name}>{p.name}</b>
      <small>{p.builtin ? SCENES[p.base].desc : `基于 ${SCENES[p.base].name}`}</small>
    </button>
  );
  return (
    <>
      <div className={s.h}>内置</div>
      {BUILTIN_PRESETS.map(row)}
      <div className={s.h}>我的</div>
      {mine.length > 0 ? mine.map(row) : <div className={s.none}>还没有。选一个内置预设，复制一份再改。</div>}
    </>
  );
}

function Editor({ p, onCopied, onDelete }: { p: Preset; onCopied(id: string): void; onDelete(): void }) {
  const { copyPreset, renamePreset, setPresetBase } = useActions();
  const [renaming, setRenaming] = useState(false);
  return (
    <>
      <div className={s.head}>
        <div className={s.title}>
          {renaming ? (
            <RenameBox label="预设名字" name={p.name} save={(n) => renamePreset(p.id, n)} onDone={() => setRenaming(false)} />
          ) : (
            <h2>
              <span title={p.name}>{p.name}</span>
              {!p.builtin && (
                <button type="button" className={c.cb} aria-label="重命名" title="重命名" onClick={() => setRenaming(true)}>
                  <Icon name="edit" />
                </button>
              )}
            </h2>
          )}
        </div>
        {p.builtin ? (
          <Button onClick={() => onCopied(copyPreset(p.id))}>复制为我的预设</Button>
        ) : (
          <Button variant="soft" onClick={onDelete}>
            删除
          </Button>
        )}
      </div>
      {p.builtin && (
        <div className={s.ro}>
          <Icon name="clock" />
          内置预设不能直接改。复制一份后，下面的开关都能调。
        </div>
      )}
      <div className={s.body}>
        <fieldset disabled={p.builtin} className={s.fields}>
          <Group title="格式">
            <div role="radiogroup" aria-label="格式">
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
  const { name, desc, args } = SCENES[base];
  const flags = args.map(psQuote).join(' ');
  return (
    <button type="button" role="radio" aria-checked={on} className={s.pick} onClick={onPick}>
      <span className={s.rd} />
      <span className={s.ol}>
        <b>{name}</b>
        <span>{desc}</span>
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
  const select = (label: string, desc: string, flag: string, on: boolean, value: string, choices: readonly (readonly [string, string])[], onChange: (v: string) => void) => (
    <OptRow label={label} desc={desc}>
      <Flag on={on}>{flag}</Flag>
      <select aria-label={label} className={s.in} value={value} onChange={(e) => onChange(e.target.value)}>
        {choices.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </OptRow>
  );
  return (
    <>
      <Group title="嵌入到文件里">
        {toggle('embedMetadata', '元数据', '标题、作者、日期写进文件，媒体库能自动整理', '--embed-metadata')}
        {toggle('embedThumbnail', '封面', '把预览图写成文件封面', '--embed-thumbnail')}
        {toggle('embedChapters', '章节', '播放器里能按章节跳转。开了元数据就已经包含', '--embed-chapters')}
      </Group>
      <Group title="字幕">
        {toggle('embedSubs', '嵌入字幕', music ? '音乐文件里放不了字幕，所以音乐预设不会下载字幕' : '只对 MP4 / MKV / WebM 有效', '--embed-subs', !music)}
        {o.embedSubs && !music && (
          <>
            <TextRow label="字幕语言" desc="逗号分隔，例如 en,zh-Hans。视频没有的语言会跳过" flag="--sub-langs" on value={o.subLangs} read={readSubLangs} onSave={(subLangs) => set({ subLangs })} />
            {toggle('autoSubs', '包含自动生成的字幕', '网站机器生成的字幕，准确度一般', '--write-auto-subs')}
          </>
        )}
      </Group>
      <Group title="处理">
        {select(
          'SponsorBlock 去片段',
          '社区标注的赞助、片头片尾。会联网访问 SponsorBlock。切点要重新编码，会明显变慢',
          '--sponsorblock-remove',
          o.sponsorblockRemove !== null,
          o.sponsorblockRemove ?? '',
          [['', '不处理'], ...SPONSOR_CHOICES],
          (v) => set({ sponsorblockRemove: v || null }),
        )}
        {toggle('splitChapters', '按章节拆成多个文件', '长视频、专辑合集适用。完整的那个文件也会留着', '--split-chapters')}
        {toggle('hlsUseMpegts', '直播流用 MPEG-TS', '只对直播任务生效。录制中断时文件不会坏', '--hls-use-mpegts')}
      </Group>
      <Group title="网络">
        <OptRow label="并发分片" desc="同一个视频分几段同时下。HLS / DASH 分片格式才明显变快">
          <Flag on={o.concurrentFragments > 1}>-N {o.concurrentFragments}</Flag>
          <Stepper label="并发分片" value={o.concurrentFragments} {...FRAGMENTS} onChange={(concurrentFragments) => set({ concurrentFragments })} />
        </OptRow>
        <TextRow
          label="限速"
          desc={`每个任务单独限速。同时下 ${limit} 个时，总带宽最多是 ${limit} 倍`}
          flag="--limit-rate"
          on={o.limitRate !== ''}
          placeholder="不限，例如 5M"
          value={o.limitRate}
          read={readLimitRate}
          onSave={(limitRate) => set({ limitRate })}
        />
        {select('浏览器伪装', '个别网站拦截非浏览器请求时再开', '--impersonate', o.impersonate !== null, o.impersonate ?? '', [['', '不伪装'], ...IMPERSONATE_CHOICES], (v) =>
          set({ impersonate: v || null }),
        )}
        <Later label="外部下载器 aria2c" desc="多一个依赖，v1 先用并发分片" flag="--external-downloader aria2c" />
        <Later label="读取浏览器 Cookie" desc="会员、年龄限制内容。新版 Chrome 加密会失败，Firefox 通常可用" flag="--cookies-from-browser" />
      </Group>
      <Group title="文件命名">
        {select('命名模板', '列表同步固定按上传者分文件夹', '-o', o.outputTemplate !== OUTPUT_TEMPLATES[0], o.outputTemplate, OUTPUT_TEMPLATES.map((t) => [t, t] as const), (outputTemplate) =>
          set({ outputTemplate }),
        )}
        {toggle('trimTitle', '标题最多 200 个字符', '避免 Windows 路径超长报错', '%(title).200s')}
      </Group>
    </>
  );
}

const Later = ({ label, desc, flag }: { label: string; desc: string; flag: string }) => (
  <div className={s.later}>
    <OptRow label={label} desc={desc}>
      <Flag on={false}>{flag}</Flag>
      <span className={s.soon}>后期</span>
    </OptRow>
  </div>
);

/** Saved on Enter or when it loses focus, and only once `read` accepts it. Esc puts the saved value back. */
function TextRow({ label, desc, flag, on, value, placeholder, read, onSave }: {
  label: string;
  desc: string;
  flag: string;
  on: boolean;
  value: string;
  placeholder?: string;
  read(raw: string): { value: string } | { problem: string };
  onSave(v: string): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const r = read(draft);
    if ('problem' in r) return setProblem(r.problem);
    if (r.value !== value) onSave(r.value);
    setDraft(null);
  };
  return (
    <OptRow label={label} desc={problem ? <span className={s.err} role="alert">{problem}</span> : desc}>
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
  const segments = useMemo(() => previewSegments({ paths, settings, draftUrl: '' }, p), [paths, settings, p]);
  if (!segments || !paths) return null;
  return (
    <section aria-label="命令">
      <CommandCode tool="yt-dlp" segments={segments} bin={paths.bin} flash preset={{ liveOnly: p.opts.hlsUseMpegts ? ['--hls-use-mpegts'] : [] }} className={s.cmd} />
    </section>
  );
}

function DeletePreset({ p, onClose, onGone }: { p: Preset; onClose(): void; onGone(): void }) {
  const lists = useApp((a) => Object.values(a.lists).filter((l) => l.presetId === p.id).length);
  const queue = useApp((a) => a.settings.queuePresetId === p.id);
  const { deletePreset } = useActions();
  const users = [lists > 0 && `${lists} 个列表`, queue && '下载页'].filter(Boolean).join('和');
  return (
    <ConfirmModal
      title={`删除预设「${p.name}」？`}
      sub={`${users ? `${users}在用它，会改用「${SCENES[p.base].name}」。` : '没有列表在用它。'}已经下载的文件不会动。`}
      ok="删除"
      danger
      onClose={onClose}
      onOk={() => void deletePreset(p.id).then((gone) => gone && onGone())}
    />
  );
}
