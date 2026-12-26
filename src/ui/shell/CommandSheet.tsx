import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { type ReactNode, useEffect, useMemo } from 'react';
import { flatten } from '../../core/args/build';
import { copyText, exePath, maskQuery, type ToolName } from '../../core/args/display';
import type { Segment } from '../../core/args/types';
import type { Task } from '../../core/task';
import { useT } from '../../i18n/react';
import { msg } from '../../shared/msg';
import { useActions, useApp } from '../../store/context';
import { previewListCommands } from '../../store/slices/lists';
import { presetFor } from '../../store/slices/presets';
import { previewSegments } from '../../store/slices/queue';
import { errText } from '../../store/types';
import { CommandCode } from '../components/CommandCode';
import { Icon } from '../components/Icon';
import { EASE } from '../motion/easing';
import s from './CommandSheet.module.css';

/** components.md §2.1: the bottom sheet, 350ms std (style.md §3). Reduced motion keeps only a fade. */
export function CommandSheet() {
  const sheet = useApp((a) => a.sheet);
  const { closeSheet } = useActions();
  const reduce = useReducedMotion();
  const { t } = useT();
  // A task that left the queue (cleared, cancelled) or a deleted list takes its sheet with it.
  const gone = useApp((a) => (a.sheet?.kind === 'task' && !a.order.includes(a.sheet.id)) || (a.sheet?.kind === 'list' && !a.lists[a.sheet.id]));
  useEffect(() => {
    if (gone) closeSheet();
  }, [gone, closeSheet]);

  useEffect(() => {
    if (!sheet) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSheet();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [sheet, closeSheet]);

  const hidden = reduce ? { opacity: 0 } : { y: '130%' };
  return (
    <AnimatePresence>
      {sheet && !gone && (
        <motion.section
          key="sheet"
          className={`glass ${s.sheet} ${sheet.kind === 'list' ? s.solid : ''}`}
          aria-label={t('common.command')}
          initial={hidden}
          animate={{ y: 0, opacity: 1 }}
          exit={hidden}
          transition={{ duration: reduce ? 0.15 : 0.35, ease: EASE.std }}
        >
          {sheet.kind === 'queue' ? <QueueCommand /> : sheet.kind === 'task' ? <TaskCommands id={sheet.id} /> : <ListCommands id={sheet.id} />}
          <Legend list={sheet.kind === 'list'} />
        </motion.section>
      )}
    </AnimatePresence>
  );
}

function Head({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  const { closeSheet } = useActions();
  const { t } = useT();
  return (
    <h3 className={s.h}>
      <Icon name="code" />
      <span title={title}>{title}</span>
      {sub && <small>{sub}</small>}
      {children}
      <button type="button" className={`${s.cb} ${s.close}`} aria-label={t('common.close')} title={t('common.close')} onClick={closeSheet}>
        <Icon name="x" />
      </button>
    </h3>
  );
}

/** hybrid.html queueCmd(): what a paste of the URL box would run; args new since the last render flash once. */
function QueueCommand() {
  const paths = useApp((a) => a.paths);
  const settings = useApp((a) => a.settings);
  const draftUrl = useApp((a) => a.draftUrl);
  const preset = useApp((a) => presetFor(a, a.settings.queuePresetId));
  const { t, lang } = useT();
  // `lang`: its placeholders are translated.
  const segments = useMemo(() => previewSegments({ paths, settings, draftUrl }, preset), [paths, settings, draftUrl, preset, lang]);
  if (!segments || !paths) return null;
  return (
    <>
      <Head title={t('command.pasteTitle')} sub={t('command.ytdlpArgs', { count: flatten(segments).length })}>
        <CopyButton tool="yt-dlp" args={flatten(segments)} bin={paths.bin} />
      </Head>
      <div className={s.body}>
        <CommandCode tool="yt-dlp" segments={segments} bin={paths.bin} flash />
      </div>
    </>
  );
}

const TOOL_LABEL = { ffprobe: 'command.probe', ffmpeg: 'command.remux' } as const;

/** round7 C1: yt-dlp first, then the after-checks in the order they ran. */
function TaskCommands({ id }: { id: string }) {
  const { t: tx } = useT();
  const t = useApp((a) => a.tasks[id]);
  const bin = useApp((a) => a.paths?.bin);
  if (!t || !bin) return null;
  const spawned = t.startedAt !== undefined;
  const name = t.outputName ?? t.meta.title ?? maskQuery(t.url);
  let probes = 0;
  return (
    <>
      <Head title={tx(spawned ? 'command.ran' : 'command.willRun', { name })} sub={t.toolRuns.length > 0 ? tx('command.inOrder') : undefined} />
      <div className={s.body}>
        {t.segments ? (
          <Block n={1} tool="yt-dlp" label={tx('command.downloadArgs', { count: flatten(t.segments).length })} segments={t.segments} bin={bin} />
        ) : (
          <NoArgs t={t} />
        )}
        {t.toolRuns.map((r, i) => {
          const label = tx(r.tool === 'ffprobe' && probes++ > 0 ? 'command.probeAgain' : TOOL_LABEL[r.tool]);
          return <Block key={i} n={i + 2} tool={r.tool} label={label} segments={[{ tag: 'opts', args: r.args }]} bin={bin} />;
        })}
      </div>
    </>
  );
}

/** Every channel runs these two; the second only when the first finds something new. */
function ListCommands({ id }: { id: string }) {
  const { t } = useT();
  const list = useApp((a) => a.lists[id]);
  const first = useApp((a) => a.channels[a.channelIds[id]?.[0]]);
  const n = useApp((a) => a.channelIds[id]?.length ?? 0);
  const paths = useApp((a) => a.paths);
  const preset = useApp((a) => presetFor(a, list?.presetId ?? ''));
  if (!list || !paths) return null;
  const { check, sync } = previewListCommands(list, preset, first ?? null, paths);
  return (
    <>
      <Head title={t('command.listTitle', { name: list.name })} sub={n > 1 ? t('command.firstChannel') : undefined} />
      <div className={s.body}>
        <Block n={1} tool="yt-dlp" label={t('command.listArgs', { count: flatten(check).length })} segments={check} bin={paths.bin} list />
        <Block n={2} tool="yt-dlp" label={t('command.syncArgs', { count: flatten(sync).length })} segments={sync} bin={paths.bin} list />
      </div>
    </>
  );
}

function NoArgs({ t }: { t: Task }) {
  const { t: tx } = useT();
  return <div className={s.bh}>{tx(t.status === 'cancelled' ? 'command.cancelled' : 'command.none')}</div>;
}

function Block({ n, tool, label, segments, bin, list }: { n: number; tool: ToolName; label: string; segments: Segment[]; bin: string; list?: boolean }) {
  return (
    <div className={s.blk}>
      <div className={s.bh}>
        <span className={s.n}>{n}</span>
        <b>{tool}</b>
        <small>{label}</small>
        <CopyButton tool={tool} args={flatten(segments)} bin={bin} className={s.copy} />
      </div>
      <CommandCode tool={tool} segments={segments} bin={bin} list={list} className={list ? s.tall : s.short} />
    </div>
  );
}

function CopyButton({ tool, args, bin, className }: { tool: ToolName; args: string[]; bin: string; className?: string }) {
  const { showToast } = useActions();
  const { t } = useT();
  const copy = () => {
    navigator.clipboard.writeText(copyText(exePath(tool, bin), args)).then(
      () => showToast(msg('command.copied')),
      (e: unknown) => showToast(msg('common.cannotCopy', { why: errText(e) })),
    );
  };
  return (
    <button type="button" className={`${s.cb} ${className ?? ''}`} aria-label={t('command.copyTool', { tool })} title={t('command.copyTitle')} onClick={copy}>
      <Icon name="copy" />
    </button>
  );
}

function Legend({ list }: { list: boolean }) {
  const { t } = useT();
  return (
    <div className={s.legend}>
      <span>{t('command.legendIso')}</span>
      <span className={s.acc}>{t('command.legendPreset')}</span>
      {list && <span className={s.grn}>{t('command.legendList')}</span>}
      <span className={s.pur}>{t('command.legendUrl')}</span>
      <span className={s.end}>{t('command.legendHover')}</span>
    </div>
  );
}
