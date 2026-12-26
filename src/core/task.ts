import type { SceneId, Segment } from './args/types';
import type { FormatChoice, StreamSet } from './formats';
import type { Collection } from './collection';
import { type Msg, msg } from '../shared/msg';
import { humanizeError, noFile, spawnFailed, type TaskError } from './outcome';
import type { DownloadMeta, RequestedFormat } from './runner/parse';
import type { Settled } from './runner/pool';
import type { Node, StagePlan } from './stage';
import type { PastDownload } from '../shared/history';
import { hostOf } from './urls';

export type TaskStatus =
  /** History has a finished download of this source; skip it or download again (round6 D1). */
  | 'awaiting-dup'
  | 'awaiting-name'
  | 'queued'
  | 'awaiting-format'
  | 'running'
  /** Aborted on a missing fragment; resumes by itself at `autoRetry.at`. Not written to history. */
  | 'waiting-retry'
  /** Done downloading but fragments were skipped; the user refills them or accepts the gaps (round6 G1). Not written to history. */
  | 'awaiting-gap'
  /** The link is a whole album or channel and nothing has been downloaded; the user makes it a list or takes it all here (round10 P1). */
  | 'awaiting-collection'
  | 'done'
  | 'failed'
  | 'cancelled';

export type Stage =
  | { kind: 'starting' }
  | { kind: 'download'; stream: 'video' | 'audio' | 'av' }
  | { kind: 'postprocess'; name: string }
  /** ffprobe after the download, and the remux when it is needed. Drawn on the pp node. */
  | { kind: 'verifying' };

/** ffprobe / ffmpeg runs after the download, kept so the command panel can show them next to yt-dlp's. */
export interface ToolRun {
  tool: 'ffprobe' | 'ffmpeg';
  args: string[];
}

export interface MetaFields {
  title?: string;
  durationSec?: number;
  sizeBytes?: number;
  sizeApprox?: boolean;
  uploader?: string;
  thumbnail?: string;
  extractor?: string;
  videoId?: string;
  isLive?: boolean;
}

export interface TaskMeta extends MetaFields {
  state: 'pending' | 'ok' | 'failed' | 'off';
}

export interface FragmentRetry {
  fragment: number | null;
  attempt: number;
  max: number;
}

export interface Task {
  id: string;
  url: string;
  host: string;
  presetId: string;
  /** The user's own preset as it was when pasted; later edits and deletes do not change it. Null for a built-in. */
  custom?: { name: string; base: SceneId } | null;
  choice: FormatChoice | null;
  /** From the prefetch, for the format picker. Only kept while the task has not started. */
  streams: StreamSet | null;
  /** Pasted with "pick format first" on. */
  pickFirst: boolean;
  kind: 'video' | 'music';
  status: TaskStatus;
  stage: Stage | null;
  plan: StagePlan;
  /** From DLPFMTS, or `-J` when prefetch ran with the same `-f`. Tells video from audio progress lines. */
  requested: RequestedFormat[] | null;
  meta: TaskMeta;
  segments: Segment[] | null;
  /** The name the user typed for a direct link; null means the title-hash8 default. */
  outputName: string | null;
  files: string[];
  error: TaskError | null;
  stderrTail: string[];
  /** Cleared by the next progress line. */
  retry: FragmentRetry | null;
  skippedFragments: number[];
  /** One entry per fragmented stream (`Total fragments: N`); a merged download has two. */
  fragmentTotals: number[];
  /** Auto-resume rounds used so far; `at` is set only while waiting. Survives requeue. */
  autoRetry: { round: number; at: number | null; fragment: number | null } | null;
  /** Fallbacks already applied: skipping missing fragments, and a single connection after a .part-Frag error. */
  skipMode: boolean;
  singleConn: boolean;
  /** Done but with a hole, e.g. "1 fragment missing (about 2 s)"; null when the file checked out or was not checked. */
  incomplete: Msg | null;
  /** Set while awaiting-gap. `broken`: the file does not open, so accepting it means failing. */
  gap: { reason: Msg; broken: boolean } | null;
  /** Refill runs so far. */
  gapRound: number;
  /** Set while awaiting-dup: the past download, and where the task goes if the user downloads again. */
  seen: { past: PastDownload; then: SeenFrom } | null;
  /** Set while awaiting-collection. */
  collection: Collection | null;
  toolRuns: ToolRun[];
  addedAt: number;
  startedAt?: number;
  finishedAt?: number;
}

type SeenFrom = 'queued' | 'awaiting-name' | 'awaiting-format';
const SEEN_FROM: readonly TaskStatus[] = ['queued', 'awaiting-name', 'awaiting-format'];

export type TaskEvent =
  | { type: 'seen'; past: PastDownload }
  /** The user chose to download again: back to where `seen` found it. */
  | { type: 'seen-again' }
  /** The args the pool holds for a task not yet spawned; `start` replaces them with what was spawned. */
  | { type: 'planned'; segments: Segment[] }
  | { type: 'start'; segments: Segment[]; at: number }
  | { type: 'stage'; stage: Stage }
  | { type: 'progress' }
  | ({ type: 'retry' } & FragmentRetry)
  | { type: 'fragment-skip'; index: number }
  | { type: 'fragment-total'; count: number }
  | { type: 'file'; path: string }
  | { type: 'stderr'; line: string }
  | { type: 'meta'; meta: MetaFields; source: 'prefetch' | 'download' }
  | { type: 'meta-failed' }
  | { type: 'streams'; streams: StreamSet }
  /** Everything the preset's own pick had set is replaced, so the card never shows its size or streams. */
  | { type: 'choose'; choice: FormatChoice; kind: Task['kind']; plan: StagePlan; requested: RequestedFormat[]; sizeBytes: number | null }
  /** Gives up picking and downloads with the preset, e.g. when the prefetch failed (components.md §7.2). */
  | { type: 'use-preset' }
  /** Its process has ended or never ran. */
  | { type: 'collection'; collection: Collection }
  /** A direct link got its name (null: the default). `then` is awaiting-format when the user picks formats first. */
  | { type: 'named'; name: string | null; then: 'queued' | 'awaiting-format' }
  | { type: 'formats'; requested: RequestedFormat[]; plan: StagePlan }
  /** `fresh` re-downloads a finished task from scratch and forgets earlier fallbacks; `skipMode` then sets the mode afresh. */
  | { type: 'requeue'; skipMode?: boolean; singleConn?: boolean; fresh?: boolean }
  /** Read back after a restart: a task that was on its way goes back in line; one waiting for the user keeps waiting. */
  | { type: 'restore' }
  /** A failed task gets a fresh link (an expired signed URL); output name and progress on disk stay. */
  | { type: 'relink'; url: string }
  | { type: 'verify' }
  | ({ type: 'tool-run' } & ToolRun)
  | { type: 'verified'; result: { ok: true; incomplete: Msg | null } | { ok: false; message: Msg } | { ok: 'gap'; reason: Msg; broken: boolean }; at: number }
  | { type: 'gap-accepted'; at: number }
  | { type: 'auto-retry'; round: number; at: number; fragment: number | null }
  | { type: 'settled'; settled: Settled; at: number };

export const AUTO_RETRY_ROUNDS = 3;
/** components.md §5.1: 30 s, 2 min, 5 min. Mutable only so dev builds can shorten it for end-to-end runs. */
export const autoRetryDelays = { ms: [30_000, 120_000, 300_000] };

export type RetryPlan =
  | { kind: 'resume'; round: number; delayMs: number; fragment: number | null }
  | { kind: 'skip' }
  | { kind: 'single-conn' };

/** What to do after a failure: resume later, skip missing fragments, retry on one connection, or nothing. */
export function retryPlan(t: Task): RetryPlan | null {
  if (t.status !== 'failed' || !t.error) return null;
  if (t.error.code === 'part-frag') return t.singleConn ? null : { kind: 'single-conn' };
  if (t.error.code !== 'fragment' || t.skipMode) return null;
  const round = t.autoRetry?.round ?? 0;
  if (round >= AUTO_RETRY_ROUNDS) return { kind: 'skip' };
  let fragment: number | null = null;
  for (const line of t.stderrTail) {
    const m = /fragment (\d+) not found/.exec(line);
    if (m) fragment = Number(m[1]);
  }
  return { kind: 'resume', round: round + 1, delayMs: autoRetryDelays.ms[round], fragment };
}

/** Failed, and worth running as it is. A refused link needs a new one first. */
export const canRetry = (t: Task | undefined): boolean => t?.status === 'failed' && t.error?.code !== 'denied';

export const STDERR_TAIL = 20;

/** Kept across a restart. A live recording is not: it cannot resume, so a rerun would start a new recording. */
const RESTORABLE: ReadonlySet<TaskStatus> = new Set(['queued', 'running', 'waiting-retry', 'awaiting-dup', 'awaiting-name', 'awaiting-format', 'awaiting-gap', 'awaiting-collection']);
export const isRestorable = (t: Task): boolean => RESTORABLE.has(t.status) && !t.meta.isLive;

export function createTask(i: {
  id: string;
  url: string;
  presetId: string;
  custom?: Task['custom'];
  kind: 'video' | 'music';
  pickFirst: boolean;
  prefetch: boolean;
  /** A direct link waits for its name before anything else. */
  direct?: boolean;
  /** Starts in skip mode (settings.autoSkipFragments). */
  skipMode?: boolean;
  plan: StagePlan;
  now: number;
}): Task {
  return {
    id: i.id,
    url: i.url,
    host: hostOf(i.url),
    presetId: i.presetId,
    custom: i.custom ?? null,
    choice: null,
    streams: null,
    pickFirst: i.pickFirst,
    kind: i.kind,
    status: i.direct ? 'awaiting-name' : i.pickFirst ? 'awaiting-format' : 'queued',
    stage: null,
    plan: i.plan,
    requested: null,
    meta: { state: i.prefetch || i.pickFirst ? 'pending' : 'off' },
    segments: null,
    outputName: null,
    files: [],
    error: null,
    stderrTail: [],
    retry: null,
    skippedFragments: [],
    fragmentTotals: [],
    autoRetry: null,
    skipMode: !!i.skipMode,
    singleConn: false,
    incomplete: null,
    gap: null,
    gapRound: 0,
    seen: null,
    collection: null,
    toolRuns: [],
    addedAt: i.now,
  };
}

export function metaFromDownload(m: DownloadMeta): MetaFields {
  const out: MetaFields = { isLive: m.isLive };
  if (m.title !== null) out.title = m.title;
  if (m.durationSec !== null) out.durationSec = m.durationSec;
  if (m.sizeBytes !== null) {
    out.sizeBytes = m.sizeBytes;
    out.sizeApprox = m.sizeApprox;
  }
  if (m.uploader !== null) out.uploader = m.uploader;
  if (m.thumbnail !== null) out.thumbnail = m.thumbnail;
  if (m.extractor !== null) out.extractor = m.extractor;
  if (m.id !== null) out.videoId = m.id;
  return out;
}

const FINISHED: ReadonlySet<TaskStatus> = new Set(['done', 'failed', 'cancelled']);
const UNSPAWNED: ReadonlySet<TaskStatus> = new Set(['queued', 'awaiting-name', 'awaiting-format', 'awaiting-dup']);

const nodeOf = (s: Stage): Node => (s.kind === 'starting' ? 'start' : s.kind === 'download' ? s.stream : 'pp');

/** Verifying sits on pp; a plan without pp (one single-file stream) puts it on that stream. */
export function nodeIndex(plan: StagePlan, s: Stage): number {
  if (s.kind === 'verifying') {
    const pp = plan.nodes.indexOf('pp');
    return pp >= 0 ? pp : plan.nodes.length - 2;
  }
  return plan.nodes.indexOf(nodeOf(s));
}

const sameStage = (a: Stage, b: Stage) =>
  a.kind === b.kind &&
  (a.kind !== 'download' || a.stream === (b as typeof a).stream) &&
  (a.kind !== 'postprocess' || a.name === (b as typeof a).name);

/** First value wins per field; sizeBytes and sizeApprox travel together. */
function mergeMeta(cur: TaskMeta, add: MetaFields): TaskMeta {
  const n: Record<string, unknown> = { ...cur, state: 'ok' };
  for (const [k, v] of Object.entries(add)) {
    if (k === 'sizeApprox' || v === undefined || n[k] !== undefined) continue;
    n[k] = v;
    if (k === 'sizeBytes') n.sizeApprox = add.sizeApprox ?? false;
  }
  const next = n as unknown as TaskMeta;
  const changed =
    cur.state !== 'ok' || (Object.keys(next) as (keyof TaskMeta)[]).some((k) => next[k] !== cur[k]);
  return changed ? next : cur;
}

function settle(t: Task, s: Settled, at: number): Task {
  let status: TaskStatus;
  let error: TaskError | null = null;
  if (s.kind === 'removed' || (s.kind === 'exit' && s.cancelled)) {
    status = 'cancelled';
  } else if (s.kind === 'exit' && s.code === 0) {
    // yt-dlp names the file even when it was already on disk.
    status = t.files.length > 0 ? 'done' : 'failed';
    if (status === 'failed') error = noFile();
  } else if (s.kind === 'exit') {
    status = 'failed';
    error = humanizeError(t.stderrTail, s.code);
    if (error.code === 'format' && t.choice) error = { code: 'format', message: msg('error.pickedGone') };
  } else {
    status = 'failed';
    error = spawnFailed(s.message);
  }
  return { ...t, status, error, retry: null, finishedAt: at };
}

/** Pure. An event that does not apply returns the same reference, so the store can skip the set. */
export function reduceTask(t: Task, ev: TaskEvent): Task {
  switch (ev.type) {
    case 'seen':
      return SEEN_FROM.includes(t.status) ? { ...t, status: 'awaiting-dup', seen: { past: ev.past, then: t.status as SeenFrom } } : t;
    case 'seen-again':
      return t.status === 'awaiting-dup' && t.seen ? { ...t, status: t.seen.then, seen: null } : t;
    case 'meta': {
      const meta = mergeMeta(t.meta, ev.meta);
      return meta === t.meta ? t : { ...t, meta };
    }
    case 'meta-failed':
      return t.meta.state === 'pending' ? { ...t, meta: { ...t.meta, state: 'failed' } } : t;
    case 'choose':
      return t.status === 'queued' || t.status === 'awaiting-format'
        ? {
            ...t,
            status: 'queued',
            choice: ev.choice,
            kind: ev.kind,
            plan: ev.plan,
            requested: ev.requested,
            meta: { ...t.meta, sizeBytes: ev.sizeBytes ?? undefined, sizeApprox: true },
          }
        : t;
    case 'streams':
      return UNSPAWNED.has(t.status) ? { ...t, streams: ev.streams } : t;
    case 'named':
      return t.status === 'awaiting-name' ? { ...t, status: ev.then, outputName: ev.name } : t;
    case 'use-preset':
      return t.status === 'awaiting-format' ? { ...t, status: 'queued' } : t;
    case 'collection':
      return t.status === 'queued' || t.status === 'awaiting-format' || t.status === 'running'
        ? {
            ...t,
            status: 'awaiting-collection',
            collection: ev.collection,
            stage: null,
            streams: null,
            startedAt: undefined,
            meta: { ...t.meta, state: 'ok', title: ev.collection.title ?? t.meta.title },
          }
        : t;
    case 'formats':
      return FINISHED.has(t.status) ? t : { ...t, requested: ev.requested, plan: ev.plan };
    case 'auto-retry':
      return t.status === 'failed'
        ? { ...t, status: 'waiting-retry', autoRetry: { round: ev.round, at: ev.at, fragment: ev.fragment } }
        : t;
    case 'restore':
      if (t.status === 'running' || t.status === 'queued' || t.status === 'waiting-retry') {
        return { ...reduceTask({ ...t, status: 'failed' }, { type: 'requeue' }), addedAt: t.addedAt };
      }
      return RESTORABLE.has(t.status) ? { ...t, stage: null, retry: null } : t;
    case 'requeue': {
      const from = ev.fresh ? ['done', 'failed'] : ['failed', 'cancelled', 'waiting-retry', 'awaiting-gap', 'awaiting-collection'];
      if (!from.includes(t.status)) return t;
      return {
        ...t,
        status: 'queued',
        autoRetry: ev.fresh ? null : t.autoRetry && { ...t.autoRetry, at: null },
        skipMode: ev.fresh ? !!ev.skipMode : t.skipMode || !!ev.skipMode,
        singleConn: !ev.fresh && (t.singleConn || !!ev.singleConn),
        incomplete: null,
        gap: null,
        collection: null,
        gapRound: ev.fresh ? 0 : t.gapRound + (t.status === 'awaiting-gap' ? 1 : 0),
        toolRuns: [],
        stage: null,
        requested: null,
        segments: null,
        files: [],
        error: null,
        stderrTail: [],
        retry: null,
        skippedFragments: [],
        fragmentTotals: [],
        startedAt: undefined,
        finishedAt: undefined,
      };
    }
    case 'relink':
      return t.status === 'failed' && ev.url !== t.url ? { ...t, url: ev.url, host: hostOf(ev.url) } : t;
    case 'verified': {
      if (t.status !== 'running') return t;
      const r = ev.result;
      if (r.ok === 'gap') return { ...t, status: 'awaiting-gap', gap: { reason: r.reason, broken: r.broken }, retry: null };
      return r.ok
        ? { ...t, status: 'done', incomplete: r.incomplete, retry: null, finishedAt: ev.at }
        : { ...t, status: 'failed', error: { code: 'broken', message: r.message }, retry: null, finishedAt: ev.at };
    }
    case 'gap-accepted':
      if (t.status !== 'awaiting-gap' || !t.gap) return t;
      return t.gap.broken
        ? { ...t, status: 'failed', error: { code: 'broken', message: t.gap.reason }, gap: null, finishedAt: ev.at }
        : { ...t, status: 'done', incomplete: t.gap.reason, gap: null, finishedAt: ev.at };
    case 'settled':
      return FINISHED.has(t.status) ? t : settle(t, ev.settled, ev.at);
    case 'planned':
      return UNSPAWNED.has(t.status) ? { ...t, segments: ev.segments } : t;
    case 'start':
      return t.status === 'queued'
        ? { ...t, status: 'running', stage: { kind: 'starting' }, segments: ev.segments, streams: null, startedAt: ev.at }
        : t;
  }

  if (t.status !== 'running') return t;
  switch (ev.type) {
    case 'verify':
      return t.stage?.kind === 'verifying' ? t : { ...t, stage: { kind: 'verifying' } };
    case 'tool-run':
      return { ...t, toolRuns: [...t.toolRuns, { tool: ev.tool, args: ev.args }] };
    case 'stage': {
      if (t.stage?.kind === 'verifying') return t;
      const next = nodeIndex(t.plan, ev.stage);
      const cur = t.stage ? nodeIndex(t.plan, t.stage) : -1;
      if (next < 0 || next < cur || (t.stage && sameStage(t.stage, ev.stage))) return t;
      return { ...t, stage: ev.stage };
    }
    case 'progress':
      return t.retry ? { ...t, retry: null } : t;
    case 'retry':
      return { ...t, retry: { fragment: ev.fragment, attempt: ev.attempt, max: ev.max } };
    case 'fragment-skip':
      return t.skippedFragments.includes(ev.index) ? t : { ...t, skippedFragments: [...t.skippedFragments, ev.index] };
    case 'fragment-total':
      return { ...t, fragmentTotals: [...t.fragmentTotals, ev.count] };
    case 'file':
      return t.files.includes(ev.path) ? t : { ...t, files: [...t.files, ev.path] };
    case 'stderr':
      return { ...t, stderrTail: [...t.stderrTail, ev.line].slice(-STDERR_TAIL) };
  }
}
