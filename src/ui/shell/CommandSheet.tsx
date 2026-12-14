import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { flatten } from '../../core/args/build';
import { copyText, dataRootOf, displayTokens, exePath, freshTokens, maskQuery, type ToolName } from '../../core/args/display';
import type { Segment } from '../../core/args/types';
import type { Task } from '../../core/task';
import { useActions, useApp } from '../../store/context';
import { previewSegments } from '../../store/slices/queue';
import { Icon } from '../components/Icon';
import { EASE } from '../motion/easing';
import s from './CommandSheet.module.css';

const TAG_CLASS: Partial<Record<Segment['tag'], string>> = { iso: s.iso, scene: s.scene, url: s.url };

/** components.md §2.1: the bottom sheet, 350ms std (style.md §3). Reduced motion keeps only a fade. */
export function CommandSheet() {
  const sheet = useApp((a) => a.sheet);
  const { closeSheet } = useActions();
  const reduce = useReducedMotion();
  // A task that left the queue (cleared, cancelled) takes its sheet with it.
  const gone = useApp((a) => a.sheet?.kind === 'task' && !a.order.includes(a.sheet.id));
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
          className={`glass ${s.sheet}`}
          aria-label="命令"
          initial={hidden}
          animate={{ y: 0, opacity: 1 }}
          exit={hidden}
          transition={{ duration: reduce ? 0.15 : 0.35, ease: EASE.std }}
        >
          {sheet.kind === 'queue' ? <QueueCommand /> : <TaskCommands id={sheet.id} />}
          <Legend />
        </motion.section>
      )}
    </AnimatePresence>
  );
}

function Head({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  const { closeSheet } = useActions();
  return (
    <h3 className={s.h}>
      <Icon name="code" />
      <span title={title}>{title}</span>
      {sub && <small>{sub}</small>}
      {children}
      <button type="button" className={`${s.cb} ${s.close}`} aria-label="关闭" title="关闭" onClick={closeSheet}>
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
  const segments = useMemo(() => previewSegments({ paths, settings, draftUrl }), [paths, settings, draftUrl]);
  if (!segments || !paths) return null;
  return (
    <>
      <Head title="粘贴即下载的命令" sub={`yt-dlp + ${flatten(segments).length} 个参数`}>
        <CopyButton tool="yt-dlp" args={flatten(segments)} bin={paths.bin} />
      </Head>
      <div className={s.body}>
        <Code tool="yt-dlp" segments={segments} bin={paths.bin} flash />
      </div>
    </>
  );
}

const TOOL_LABEL = { ffprobe: '检查文件', ffmpeg: '重新封装' } as const;

/** round7 C1: yt-dlp first, then the after-checks in the order they ran. */
function TaskCommands({ id }: { id: string }) {
  const t = useApp((a) => a.tasks[id]);
  const bin = useApp((a) => a.paths?.bin);
  if (!t || !bin) return null;
  const spawned = t.startedAt !== undefined;
  const name = t.outputName ?? t.meta.title ?? maskQuery(t.url);
  let probes = 0;
  return (
    <>
      <Head title={`${name} ${spawned ? '执行过的命令' : '将要执行的命令'}`} sub={t.toolRuns.length > 0 ? '按执行顺序' : undefined} />
      <div className={s.body}>
        {t.segments ? (
          <Block n={1} tool="yt-dlp" label={`下载 · ${flatten(t.segments).length} 个参数`} segments={t.segments} bin={bin} />
        ) : (
          <NoArgs t={t} />
        )}
        {t.toolRuns.map((r, i) => {
          const label = r.tool === 'ffprobe' && probes++ > 0 ? '封装后再检查' : TOOL_LABEL[r.tool];
          return <Block key={i} n={i + 2} tool={r.tool} label={label} segments={[{ tag: 'opts', args: r.args }]} bin={bin} />;
        })}
      </div>
    </>
  );
}

function NoArgs({ t }: { t: Task }) {
  return <div className={s.bh}>{t.status === 'cancelled' ? '任务已取消' : '还没有生成命令'}</div>;
}

function Block({ n, tool, label, segments, bin }: { n: number; tool: ToolName; label: string; segments: Segment[]; bin: string }) {
  return (
    <div className={s.blk}>
      <div className={s.bh}>
        <span className={s.n}>{n}</span>
        <b>{tool}</b>
        <small>{label}</small>
        <CopyButton tool={tool} args={flatten(segments)} bin={bin} className={s.copy} />
      </div>
      <Code tool={tool} segments={segments} bin={bin} />
    </div>
  );
}

function Code({ tool, segments, bin, flash = false }: { tool: ToolName; segments: Segment[]; bin: string; flash?: boolean }) {
  const tokens = displayTokens(segments, { dataRoot: dataRootOf(bin) });
  const fresh = useFresh(segments, flash);
  return (
    <div className={s.code}>
      <span>{tool}</span>
      {tokens.map((tk, i) => (
        <span
          key={`${i}:${tk.text}`}
          className={[TAG_CLASS[tk.tag], fresh.has(i) ? s.chg : ''].filter(Boolean).join(' ') || undefined}
          title={tk.full ?? undefined}
        >
          {tk.text}
        </span>
      ))}
    </div>
  );
}

/** Indexes new since the args last changed. Not the URL, nor the temp folder named after it: typing in the box would flash on every key. */
function useFresh(segments: Segment[], on: boolean): Set<number> {
  const blank = (a: string) => (a.startsWith('temp:') ? 'temp:' : '');
  const flat = flatten(segments.map((x) => (x.tag === 'url' ? { ...x, args: x.args.map(() => '') } : { ...x, args: x.args.map((a) => blank(a) || a) })));
  const sig = flat.join('\0');
  const [st, setSt] = useState({ sig, flat, fresh: new Set<number>() });
  if (on && st.sig !== sig) setSt({ sig, flat, fresh: freshTokens(st.flat, flat) });
  return on ? st.fresh : EMPTY;
}
const EMPTY = new Set<number>();

function CopyButton({ tool, args, bin, className }: { tool: ToolName; args: string[]; bin: string; className?: string }) {
  const { showToast } = useActions();
  const copy = () => {
    navigator.clipboard.writeText(copyText(exePath(tool, bin), args)).then(
      () => showToast('已复制，可以直接粘贴到 PowerShell 运行'),
      (e: unknown) => showToast(`没能复制：${e instanceof Error ? e.message : String(e)}`),
    );
  };
  return (
    <button type="button" className={`${s.cb} ${className ?? ''}`} aria-label={`复制 ${tool} 命令`} title="复制完整命令（含完整路径和链接）" onClick={copy}>
      <Icon name="copy" />
    </button>
  );
}

function Legend() {
  return (
    <div className={s.legend}>
      <span>虚线框：隔离参数，每次固定附加</span>
      <span className={s.acc}>强调色：预设</span>
      <span className={s.pur}>紫色：链接</span>
      <span className={s.end}>… 处悬停看全文，复制的是完整内容</span>
    </div>
  );
}
