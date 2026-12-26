import { buildArgs, tempDirOf } from '../../core/args/build';
import { URL_PLACEHOLDER } from '../../core/args/display';
import { LIST_TEMPLATE } from '../../core/args/presets';
import type { Job, Paths, Preset, Segment } from '../../core/args/types';
import { estimateSize, findAudio, findVideo, type FormatChoice, isPickable, kindOfChoice, requestedOf } from '../../core/formats';
import { archiveKey, freeName, parsePlaylistInfo, type PlaylistInfo } from '../../core/listSync';
import { type Collection, collectionFromJson, collectionWatch } from '../../core/collection';
import { fromJson } from '../../core/meta';
import { type Kind, kindOfPreset } from '../../core/queue';
import type { Settled } from '../../core/runner/pool';
import { planStages } from '../../core/stage';
import { canRetry, createTask, isRestorable, reduceTask, type RetryPlan, retryPlan, type Task, type TaskEvent, type ToolRun } from '../../core/task';
import { judge, needsVerify, parseProbe, probeArgs, repairArgs, repairTmp } from '../../core/verify';
import { eventsOfLine, planArgsOf } from '../../core/taskEvents';
import { extractUrls, findDuplicate, isDirectUrl, isListPage, normalizeUrl, playlistIdOf, sanitizeName, tempKey, urlHash8, urlKey } from '../../core/urls';
import type { NewHistoryRow, QueueRow, SourceQuery } from '../../platform/sql/repos';
import type { ListRow } from '../../platform/types';
import type { Settings } from '../../core/settings';
import type { HistoryItem, PastDownload } from '../../shared/history';
import { t as text, tr } from '../../i18n';
import { type Msg, msg } from '../../shared/msg';
import type { AppPaths } from '../../shared/paths';
import { runEffects, withRealSize } from '../effects';
import { createQueuePersist } from '../persist';
import { type AppState, errText, type Slice } from '../types';
import { presetFor, presetOfRow } from './presets';

export const DUPLICATE_TOAST = msg('toast.duplicate');
export const CANCELLED_TOAST = msg('toast.cancelled');
export const NO_URL_TOAST = msg('toast.noUrl');

export interface Counters {
  /** Download slots in use; live recordings are counted in `live` instead (round3 H1). */
  running: number;
  prefetching: number;
  live: number;
}

/** `none`: asked, and the link's `list=` is not a playlist that can be downloaded. */
export type PlaylistLookup = { state: 'loading' } | { state: 'none' } | ({ state: 'ok' } & PlaylistInfo);

export interface QueueSlice {
  /** Processes the two pools have started and not yet settled. Queued tasks are not counted. */
  counters: Counters;
  tasks: Record<string, Task>;
  /** Cards on screen. A cancelled task leaves at once and stays in `tasks` until its processes have ended. */
  order: string[];
  /** The URL box. In the store because the command preview shows it. */
  draftUrl: string;
  /** Throws before boot. Duplicates are skipped with a toast; text without a link toasts too.
   * Links to a whole playlist or channel open the new-list window instead. Returns how many links were taken. */
  addFromText(text: string): number;
  setDraft(text: string): void;
  /** Adds the draft and clears it; a draft without a link stays so the user can fix it. */
  submitDraft(): void;
  cancel(id: string): void;
  /** Runs a failed task again with the same args, so yt-dlp resumes its .part file. */
  retryTask(id: string): void;
  /** Every failed card that can run again as it is; ones needing a new link stay. */
  retryAllFailed(): void;
  clearFinished(): void;
  /** Downloads a failed history row again, as a card. `job` is what the row kept; `list` is its list, if that still exists. */
  retryFromHistory(h: HistoryItem, job: string | null, list: ListRow | null): boolean;
  /** After its failed history row is deleted: removes the .part it could have resumed from. False when there is none, or a card still uses it. */
  dropJobTemp(job: string | null): boolean;
  /** On a done task: open its file with the default app, or show it in Explorer. */
  openFile(id: string): void;
  revealFile(id: string): void;
  /** Direct links waiting for a name, in paste order; the name window shows the first. */
  naming: string[];
  /** Tasks whose source history already has, in the order found; the window shows the first (round6 D1). */
  seenQueue: string[];
  /** Drops the task quietly; nothing is written to history. */
  discard(id: string): void;
  /** discard, for a task whose source was seen before. */
  skipSeen(id: string): void;
  skipAllSeen(): void;
  /** Downloads it again with --force-overwrites, so a file still on disk is replaced instead of reported as there. */
  downloadAgain(id: string): void;
  /** Empty or unusable text means the title-hash8 default. Starts the task unless it waits for a format pick. */
  nameTask(id: string, raw: string): void;
  nameAllDefault(): void;
  /** By task id: the playlist its link names besides the video. Missing until asked, and for links that name none. */
  playlists: Record<string, PlaylistLookup>;
  /** Asks yt-dlp once per task; later calls do nothing. */
  lookupPlaylist(id: string): void;
  /** Rebuilds a waiting task's args from the user's pick. False when it is too late. The picker slice holds and releases it. */
  chooseFormat(id: string, choice: FormatChoice): boolean;
  /** On a task waiting to auto-resume: resume now, or give up on the missing fragments and skip them. */
  retryNow(id: string): void;
  skipMissing(id: string): void;
  /** Starts an incomplete file over with --force-overwrites. */
  redownload(id: string): void;
  /** On a task awaiting-gap: delete the gappy file and rerun, so only the skipped fragments are fetched (round6 G1). */
  fillGaps(id: string): Promise<void>;
  /** On a task awaiting-gap: keep the file as it is (done, incomplete) or, if it does not open, fail it. */
  acceptGaps(id: string): void;
  /** On a task awaiting-collection: opens the new-list window filled in; creating the list drops the card. */
  collectionToList(id: string): void;
  /** On a task awaiting-collection: downloads every entry into this one card, with the preset. */
  downloadCollection(id: string): void;
  /** Live stop-and-save: yt-dlp finishes and saves the recording instead of being killed. */
  stopLive(id: string): Promise<void>;
  /** The failed task whose "Resume with new link" form is open (mock J1). */
  relinkId: string | null;
  openRelink(id: string): void;
  closeRelink(): void;
  /** Resumes a failed task with a new link and/or headers, keeping its -o. Returns why it refused, or null. */
  replaceUrl(id: string, url: string, headers: string[]): Msg | null;
  /** Once per start, after deps are ready: reads back the unfinished tasks and resumes them. Resolves how many came back. */
  restoreQueue(): Promise<number>;
  /** Before the window closes: writes the queue, then ignores the exits of the processes being killed. */
  prepareClose(): Promise<void>;
}

export const prefetchId = (id: string) => `${id}:prefetch`;
export const playlistJobId = (id: string) => `${id}:playlist`;

const CANCELLABLE: ReadonlySet<Task['status']> = new Set(['awaiting-dup', 'awaiting-name', 'queued', 'awaiting-format', 'awaiting-collection', 'running', 'waiting-retry']);

type SingleJob = Extract<Job, { kind: 'single' }>;
/** What a task's args are built from, kept so naming, skip mode and a new link can rebuild them. */
interface JobCtx {
  job: SingleJob;
  preset: Preset;
  paths: Paths;
  pickFirst: boolean;
  /** settings.autoSkipFragments when pasted; a fresh re-download starts in this mode again. */
  autoSkip: boolean;
  /** The user chose to download the whole collection here, so it is not asked about again. */
  wholeCollection?: boolean;
  /** One video of this list, retried on its own. The app adds it to the list's archive; yt-dlp would add a file with gaps too. */
  listId?: string;
  /** The failed history row this run's result takes the place of. */
  replaces?: number;
}

const dirFor = (kind: Kind, s: Settings) => (kind === 'music' ? s.musicDir : s.videoDir);

/** What a paste of `url` builds; the command preview calls it too, so both show the same args. */
function jobCtxFor(url: string, preset: Preset, settings: Settings, paths: AppPaths): { ctx: JobCtx; kind: Kind; direct: boolean } {
  const { pickFirst, autoSkipFragments: autoSkip } = settings;
  const kind = kindOfPreset(preset.base);
  const argPaths: Paths = {
    bin: paths.bin,
    cache: paths.cache,
    outputDir: dirFor(kind, settings),
    archivesDir: paths.archives,
  };
  const direct = isDirectUrl(url);
  // A direct link is held until named; the hash keeps it apart from every other master.m3u8 meanwhile.
  const job: SingleJob = { kind: 'single', url, skipMissing: autoSkip, temp: tempKey(url), ...(direct ? { output: { hash: urlHash8(url) } } : {}) };
  return { ctx: { job, preset, paths: argPaths, pickFirst, autoSkip }, kind, direct };
}

const segmentsOf = (c: JobCtx) => buildArgs(c.job, c.preset, c.paths);

const customOf = (p: Preset): Task['custom'] => (p.builtin ? null : { name: tr(p.name), base: p.base });

/** Null when a history row has no job, or one this version cannot build args from. */
function readJob(json: string | null): JobCtx | null {
  try {
    const c: JobCtx | null = json === null ? null : JSON.parse(json);
    if (c) segmentsOf(c);
    return c;
  } catch {
    return null;
  }
}

export function readPlaylist(stdout: string): PlaylistInfo | null {
  try {
    return parsePlaylistInfo(JSON.parse(stdout));
  } catch {
    return null;
  }
}

const PLACEHOLDER_URL = 'https://example.invalid/';

/** What a paste would run: the first link in the URL box, or `<url>` when there is none. Null before boot. */
export function previewSegments(a: Pick<AppState, 'paths' | 'settings' | 'draftUrl'>, preset: Preset): Segment[] | null {
  if (!a.paths) return null;
  // A list page never runs as a card.
  const url = extractUrls(a.draftUrl).urls.find((u) => !isListPage(u));
  const segments = segmentsOf(jobCtxFor(url ?? PLACEHOLDER_URL, preset, a.settings, a.paths).ctx);
  if (url) return segments;
  // The temp folder is named after the link, so without one its name is a placeholder too.
  const hash = text('command.hashPlaceholder');
  const noKey = (a: string) => (a.startsWith('temp:') ? a.replace(/[0-9a-f]{8}$/, hash) : a);
  return segments.map((s) => (s.tag === 'url' ? { ...s, args: [URL_PLACEHOLDER] } : { ...s, args: s.args.map(noKey) }));
}

export const RESTORED_TOAST = (count: number) => msg('toast.restored', { count });

export const createQueueSlice: Slice<QueueSlice> = (rawSet, get, { platform, pools, progress }) => {
  let seq = 0;
  // Every change to tasks or order goes through here, so the copy on disk follows (architecture.md §3.2).
  const set = (p: Partial<AppState>) => {
    rawSet(p);
    persist.schedule();
  };
  let closing = false;
  let restored = false;
  /** Prefetch pool ids still queued or running. */
  const helpers = new Set<string>();
  const jobs = new Map<string, JobCtx>();

  const snapshot = (): QueueRow[] => {
    const { tasks, order } = get();
    return order.flatMap((id, pos) => {
      const t = tasks[id];
      const c = jobs.get(id);
      return t && c && isRestorable(t) ? [{ id, pos, taskJson: JSON.stringify(t), jobJson: JSON.stringify(c) }] : [];
    });
  };
  let persistError = '';
  const persist = createQueuePersist(platform.db.queue, snapshot, (e) => {
    // One toast per distinct error: a broken disk would otherwise toast on every change.
    if (errText(e) === persistError) return;
    persistError = errText(e);
    get().showToast(msg('toast.queueNotSaved', { why: persistError }));
  });

  /** What a restored task waits on: the pool, the name or seen window, a format pick, or the user's gap decision. */
  const resume = (t: Task, c: JobCtx) => {
    const segments = segmentsOf(c);
    const planArgs = planArgsOf(segments);
    if (t.status === 'awaiting-gap' || t.status === 'awaiting-collection') return;
    enqueueDownload(t.id, segments, t.status !== 'queued');
    if (t.status === 'awaiting-name') set({ naming: [...get().naming, t.id] });
    if (t.status === 'awaiting-dup') set({ seenQueue: [...get().seenQueue, t.id] });
    // Without a new prefetch, one named or answered later would wait for its formats forever.
    if (c.pickFirst && t.status !== 'queued' && !t.streams) enqueuePrefetch(t.id, t.url, c.preset, c.paths, planArgs, true);
  };
  /** Every change to the pool's args goes through here, so the card's command sheet shows the same array. */
  const plan = (id: string, segments: Segment[]) => {
    pools.download.update(id, segments);
    dispatch(id, { type: 'planned', segments });
  };

  const dispatch = (id: string, ev: TaskEvent): void => {
    const t = get().tasks[id];
    // Closing kills every process; those exits must not cancel tasks or delete their temp folders.
    if (!t || closing) return;
    const next = reduceTask(t, ev);
    if (next === t) return;
    set({ tasks: { ...get().tasks, [id]: next } });
    if (next.meta.isLive && next.status === 'running') pools.download.detach(id);
    // A failure with a recovery plan is not final, so it skips history (components.md §5.1).
    const plan = next.status === 'failed' && t.status !== 'failed' ? retryPlan(next) : null;
    if (plan) applyPlan(id, plan);
    else runEffects(t, next, { platform, record: (row) => record(id, row), notifyOnDone: () => get().settings.notifyOnDone });
    if (next.status === 'done' && t.status !== 'done') void archiveRetried(id, next);
    if (next.status === 'cancelled' && t.status !== 'cancelled') finishCancel(id);
    if (leavesForGood(t, next)) dropTemp(id);
  };

  let recording: Promise<unknown> = Promise.resolve();
  /** One at a time, so a second failure knows the row the first one left. */
  const record = (id: string, row: NewHistoryRow) => {
    const c = jobs.get(id);
    const { replaces: _r, ...job } = c ?? {};
    // Only a failure is retried from its row.
    const jobJson = c && row.status !== 'done' ? JSON.stringify(job) : null;
    recording = recording
      .then(() => withRealSize(platform, row))
      .then((r) => platform.db.history.insert({ ...r, listId: c?.listId ?? null, jobJson }, c?.replaces))
      .then((rowId) => {
        if (c) c.replaces = row.status === 'done' ? undefined : rowId;
        get().historyChanged();
        persist.schedule();
      })
      .catch((e) => get().showToast(msg('toast.historyNotSaved', { why: errText(e) })));
  };

  const archiveRetried = async (id: string, { meta: m }: Task) => {
    const listId = jobs.get(id)?.listId;
    if (!listId || !get().lists[listId] || !m.extractor || !m.videoId) return;
    try {
      await platform.archive.add(listId, [archiveKey(m.extractor, m.videoId)]);
    } catch (e) {
      get().showToast(msg('toast.archiveNotAdded', { why: errText(e) }));
    }
  };

  /** A failed task keeps its temp folder, so a retry resumes the .part; one past refilling has nothing left to resume. */
  const leavesForGood = (prev: Task, next: Task) =>
    (next.status === 'done' && prev.status !== 'done') || (next.status === 'failed' && prev.status === 'awaiting-gap');
  const tempDir = (c: JobCtx | null | undefined): string | null => (c?.job.temp ? tempDirOf(c.paths.outputDir, c.job.temp) : null);
  const tempOf = (id: string) => tempDir(jobs.get(id));
  const dropTemp = (id: string) => removeTemp(tempOf(id));
  const removeTemp = (dir: string | null) => {
    if (dir) platform.files.removeTemp(dir).catch((e) => get().showToast(msg('toast.tempNotRemoved', { why: errText(e) })));
  };

  /** Not awaited: yt-dlp creates the folder itself, and hiding its parent works before or after. */
  const prepareTemp = (id: string) => {
    const dir = tempOf(id);
    if (dir) platform.files.prepareTemp(dir).catch(() => {});
  };

  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const clearTimer = (id: string) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  };

  /** Same args resume the .part; the flags rebuild them for skip mode, a single connection or a fresh download. */
  const requeueWith = (id: string, flags: { skipMode?: boolean; singleConn?: boolean; fresh?: boolean }) => {
    const c = jobs.get(id);
    if (!c) return;
    clearTimer(id);
    if (flags.fresh) c.job = { ...c.job, skipMissing: c.autoSkip, singleConn: false, forceOverwrites: true };
    else c.job = { ...c.job, forceOverwrites: false };
    if (flags.skipMode) c.job = { ...c.job, skipMissing: true };
    if (flags.singleConn) c.job = { ...c.job, singleConn: true };
    const segments = segmentsOf(c);
    dispatch(id, { type: 'requeue', ...flags, ...(flags.fresh ? { skipMode: c.autoSkip } : {}) });
    enqueueDownload(id, segments, false);
  };

  function applyPlan(id: string, plan: RetryPlan) {
    if (plan.kind === 'skip') return requeueWith(id, { skipMode: true });
    if (plan.kind === 'single-conn') return requeueWith(id, { singleConn: true });
    dispatch(id, { type: 'auto-retry', round: plan.round, at: Date.now() + plan.delayMs, fragment: plan.fragment });
    timers.set(id, setTimeout(() => requeueWith(id, {}), plan.delayMs));
  }

  /** Ids in the after-check, and those whose check the user cancelled. Tool runs use `${id}:check`. */
  const checking = new Set<string>();
  const checkCancelled = new Set<string>();

  const runTool = (id: string, tool: ToolRun['tool'], args: string[]) =>
    new Promise<{ code: number | null; stdout: string }>((resolve) => {
      dispatch(id, { type: 'tool-run', tool, args });
      const out: string[] = [];
      platform.runner
        .run(`${id}:check`, args, (ev) => {
          if (ev.type === 'line' && ev.stream === 'stdout') out.push(ev.text);
          if (ev.type === 'exit') resolve({ code: ev.cancelled ? null : ev.code, stdout: out.join('\n') });
        }, tool)
        .catch(() => resolve({ code: null, stdout: '' }));
    });

  /** components.md §5.1: ffprobe, one remux if the container or duration is off, then done, incomplete or broken. */
  async function verify(id: string) {
    const t = get().tasks[id];
    if (!t) return;
    const file = t.files[t.files.length - 1];
    const cuts = t.meta.extractor === 'Youtube' && !!jobs.get(id)?.preset.opts.sponsorblockRemove;
    checking.add(id);
    dispatch(id, { type: 'verify' });
    const stop = () => {
      if (!checkCancelled.has(id)) return false;
      dispatch(id, { type: 'settled', settled: { kind: 'exit', code: null, cancelled: true }, at: Date.now() });
      return true;
    };
    const end = (result: Extract<TaskEvent, { type: 'verified' }>['result']) => dispatch(id, { type: 'verified', result, at: Date.now() });
    try {
      for (let repaired = false; ; repaired = true) {
        const probe = await runTool(id, 'ffprobe', probeArgs(file));
        if (stop()) return;
        const v = judge(probe.code === 0 ? parseProbe(probe.stdout) : null, {
          file,
          // SponsorBlock covers only YouTube, and what it cuts is not missing.
          expectedSec: cuts ? undefined : (t.meta.durationSec ?? get().tasks[id]?.meta.durationSec),
          skipped: t.skippedFragments.length,
          repaired,
        });
        if (v.kind === 'ok') return end({ ok: true, incomplete: null });
        // Only a skip-mode run kept fragments to refill from; a live recording's are gone (archive-and-gaps.md).
        const refillable = t.skipMode && t.skippedFragments.length > 0 && !t.meta.isLive;
        if (refillable && v.kind === 'incomplete') return end({ ok: 'gap', reason: v.reason, broken: false });
        if (refillable && v.kind === 'broken') return end({ ok: 'gap', reason: v.message, broken: true });
        if (v.kind === 'incomplete') return end({ ok: true, incomplete: v.reason });
        if (v.kind === 'broken') return end({ ok: false, message: v.message });
        const args = repairArgs(file);
        if (!args) return end({ ok: false, message: msg('verify.noMuxer') });
        const remux = await runTool(id, 'ffmpeg', args);
        if (stop()) return;
        if (remux.code !== 0) return end({ ok: false, message: msg('verify.remuxFailed') });
        try {
          await platform.files.replace(repairTmp(file), file);
        } catch (e) {
          return end({ ok: false, message: msg('verify.replaceFailed', { why: errText(e) }) });
        }
        if (stop()) return;
      }
    } finally {
      checking.delete(id);
      checkCancelled.delete(id);
    }
  }

  const doneFile = (id: string): string | null => {
    const t = get().tasks[id];
    return t?.status === 'done' ? (t.files[t.files.length - 1] ?? null) : null;
  };

  /** The toast promises every process has ended, so it waits for the prefetch too. */
  const finishCancel = (id: string): void => {
    if (get().tasks[id]?.status !== 'cancelled' || helpers.has(prefetchId(id)) || helpers.has(playlistJobId(id))) return;
    const { [id]: _gone, ...tasks } = get().tasks;
    const { [id]: _p, ...playlists } = get().playlists;
    // Every process has ended, so nothing still writes there.
    dropTemp(id);
    jobs.delete(id);
    set({ tasks, playlists, order: get().order.filter((x) => x !== id) });
    if (!quiet.delete(id)) get().showToast(CANCELLED_TOAST);
  };

  /** Discarded: leaves like a cancel, without the cancel toast. */
  const quiet = new Set<string>();

  /** Where a task goes once nothing holds it back: the name window, the format pick, or the download pool. */
  const admit = (id: string) => {
    const t = get().tasks[id];
    if (t?.status === 'awaiting-name' && !get().naming.includes(id)) set({ naming: [...get().naming, id] });
    else if (t?.status === 'awaiting-format') presetIfNoPick(id);
    // An open picker still holds it and releases it on close.
    else if (t?.status === 'queued' && get().picker?.taskId !== id) pools.download.release(id);
  };

  /** True when history has the source and the task now waits for the user. A failed lookup never blocks a download. */
  const checkHistory = async (id: string, q: SourceQuery): Promise<boolean> => {
    let past: PastDownload | null = null;
    try {
      past = await platform.db.history.findDone(q);
    } catch (e) {
      get().showToast(msg('toast.historyNotChecked', { why: errText(e) }));
    }
    // Overwriting means the user already chose to download it again.
    if (!past || !get().order.includes(id) || jobs.get(id)?.job.forceOverwrites) return false;
    dispatch(id, { type: 'seen', past });
    if (get().tasks[id]?.status !== 'awaiting-dup') return false;
    if (get().picker?.taskId === id) set({ picker: null });
    if (!get().seenQueue.includes(id)) set({ seenQueue: [...get().seenQueue, id] });
    return true;
  };

  /** The prefetch knows the extractor and id, which catch another link to the same video. Too late once it runs. */
  const checkSource = async (id: string, extractor: string | undefined, videoId: string | undefined) => {
    const t = get().tasks[id];
    // A retry was asked for already, whatever history says.
    if (!t || !extractor || !videoId || extractor === 'Generic' || jobs.get(id)?.replaces !== undefined) return;
    if (t.status !== 'queued' && t.status !== 'awaiting-name' && t.status !== 'awaiting-format') return;
    const queued = t.status === 'queued';
    if (queued && !pools.download.hold(id)) return;
    const seen = await checkHistory(id, { urlKey: urlKey(t.url), extractor, videoId });
    if (!seen && queued) admit(id);
  };

  /** Nothing to pick from, once the prefetch has answered: download with the preset instead (components.md §7.2). */
  const presetIfNoPick = (id: string) => {
    const t = get().tasks[id];
    if (t?.status !== 'awaiting-format' || t.meta.state === 'pending') return;
    if (t.streams && !t.meta.isLive && isPickable(t.streams, t.kind)) return;
    dispatch(id, { type: 'use-preset' });
    pools.download.release(id);
    const preset = jobs.get(id)?.preset.name ?? '';
    get().showToast(msg(t.meta.state === 'failed' ? 'picker.cannotRead' : 'picker.nothingToPick', { preset }));
  };

  /** Links found to be collections whose download is being stopped. */
  const collections = new Map<string, Collection>();
  /** The card asks only once the process has ended, so either answer can start at once. */
  const stopForCollection = (id: string, c: Collection) => {
    collections.set(id, c);
    pools.download.cancel(id);
  };

  const enqueuePrefetch = (id: string, url: string, preset: Preset, paths: Paths, planArgs: string[], anyFormat: boolean) => {
    const stdout: string[] = [];
    helpers.add(prefetchId(id));
    pools.prefetch.enqueue({
      id: prefetchId(id),
      segments: buildArgs({ kind: 'prefetch', url, anyFormat }, preset, paths),
      onEvent: (ev) => {
        if (ev.type === 'line' && ev.stream === 'stdout') stdout.push(ev.text);
      },
      onSettled: (r: Settled) => {
        helpers.delete(prefetchId(id));
        const cancelled = r.kind === 'removed' || (r.kind === 'exit' && r.cancelled);
        if (!cancelled) {
          const info = r.kind === 'exit' && r.code === 0 ? fromJson(stdout.join('\n')) : null;
          const found = info || r.kind !== 'exit' || r.code !== 0 || jobs.get(id)?.wholeCollection ? null : collectionFromJson(stdout.join('\n'));
          const status = get().tasks[id]?.status;
          // A running download finds out by itself; one waiting on another question does once it runs.
          if (found && (status === 'queued' || status === 'awaiting-format')) {
            stopForCollection(id, found);
          } else if (!info) {
            dispatch(id, { type: 'meta-failed' });
            presetIfNoPick(id);
          } else if (anyFormat) {
            // Without the preset's -f, the size and requested formats describe yt-dlp's default pick, not this download.
            const { sizeBytes: _s, sizeApprox: _a, ...meta } = info.meta;
            dispatch(id, { type: 'meta', meta, source: 'prefetch' });
          } else {
            dispatch(id, { type: 'meta', meta: info.meta, source: 'prefetch' });
            // DLPFMTS from the download itself wins if it came first.
            if (info.requested && get().tasks[id]?.requested === null) {
              dispatch(id, { type: 'formats', requested: info.requested, plan: planStages(planArgs, info.requested) });
            }
          }
          if (info) {
            dispatch(id, { type: 'streams', streams: info.streams });
            void checkSource(id, info.meta.extractor, info.meta.videoId).then(() => presetIfNoPick(id));
          }
        }
        finishCancel(id);
      },
    });
  };

  const enqueueDownload = (id: string, segments: Segment[], held: boolean) => {
    let planArgs: string[] = [];
    let watch: ReturnType<typeof collectionWatch> | null = null;
    prepareTemp(id);
    pools.download.enqueue({
      id,
      segments,
      onStart: (spawned) => {
        // Not the args from enqueue: a format pick may have replaced them since.
        planArgs = planArgsOf(spawned);
        watch = jobs.get(id)?.wholeCollection ? null : collectionWatch();
        dispatch(id, { type: 'start', segments: spawned, at: Date.now() });
      },
      onEvent: (ev) => {
        if (ev.type !== 'line' || collections.has(id)) return;
        const t = get().tasks[id];
        if (!t) return;
        const found = ev.stream === 'stdout' ? watch?.(ev.text) : null;
        if (found) return stopForCollection(id, found);
        const { line, events } = eventsOfLine(ev.text, ev.stream, t, planArgs);
        if (line.kind === 'progress') {
          const { percent, downloadedBytes: downloaded, totalBytes: total, speed, eta } = line;
          progress.push(id, { percent, downloaded, total, speed, eta });
        } else if (line.kind === 'ffmpeg-progress') {
          progress.push(id, { percent: null, downloaded: line.sizeBytes, total: null, speed: null, eta: null, elapsed: line.timeSec });
        }
        for (const e of events) dispatch(id, e);
      },
      onSettled: (r) => {
        progress.settle(id);
        const found = collections.get(id);
        collections.delete(id);
        // Not when the user cancelled the card meanwhile, or the run ended by itself first.
        if (found && (r.kind === 'removed' || (r.kind === 'exit' && r.cancelled)) && get().order.includes(id)) {
          pools.prefetch.cancel(prefetchId(id));
          dispatch(id, { type: 'collection', collection: found });
          return;
        }
        const t = get().tasks[id];
        const clean = r.kind === 'exit' && r.code === 0 && !r.cancelled;
        if (clean && t?.status === 'running' && t.files.length > 0 && needsVerify(t)) void verify(id);
        else dispatch(id, { type: 'settled', settled: r, at: Date.now() });
      },
    }, { held });
    dispatch(id, { type: 'planned', segments });
  };

  return {
    counters: { running: 0, prefetching: 0, live: 0 },
    tasks: {},
    order: [],
    draftUrl: '',
    naming: [],
    playlists: {},

    lookupPlaylist(id) {
      const t = get().tasks[id];
      const c = jobs.get(id);
      if (!t || !c || get().playlists[id] || playlistIdOf(t.url) === null) return;
      const show = (p: PlaylistLookup) => {
        if (get().tasks[id]) set({ playlists: { ...get().playlists, [id]: p } });
      };
      const stdout: string[] = [];
      const poolId = playlistJobId(id);
      show({ state: 'loading' });
      helpers.add(poolId);
      pools.prefetch.enqueue({
        id: poolId,
        segments: buildArgs({ kind: 'playlist-info', url: t.url }, c.preset, c.paths),
        onEvent: (ev) => {
          if (ev.type === 'line' && ev.stream === 'stdout') stdout.push(ev.text);
        },
        onSettled: (r) => {
          helpers.delete(poolId);
          const info = r.kind === 'exit' && r.code === 0 ? readPlaylist(stdout.join('\n')) : null;
          show(info ? { state: 'ok', ...info } : { state: 'none' });
          finishCancel(id);
        },
      });
    },

    async restoreQueue() {
      if (restored) return 0;
      restored = true;
      let rows: QueueRow[];
      try {
        rows = await platform.db.queue.list();
      } catch (e) {
        get().showToast(msg('toast.queueNotRead', { why: errText(e) }));
        return 0;
      }
      let n = 0;
      for (const r of rows) {
        let t: Task;
        let c: JobCtx;
        try {
          t = JSON.parse(r.taskJson);
          c = JSON.parse(r.jobJson);
          segmentsOf(c);
        } catch {
          continue;
        }
        if (typeof t?.url !== 'string' || !isRestorable(t) || findDuplicate(t.url, Object.values(get().tasks))) continue;
        // A fresh id: a paste may already have taken the old one while the rows were being read.
        const back = { ...reduceTask(t, { type: 'restore' }), id: `t${++seq}` };
        jobs.set(back.id, c);
        set({ tasks: { ...get().tasks, [back.id]: back }, order: [...get().order, back.id] });
        resume(back, c);
        n++;
      }
      // Rows that did not come back are removed by the first write.
      persist.arm();
      if (n > 0) get().showToast(RESTORED_TOAST(n));
      return n;
    },

    async prepareClose() {
      // Paused first: killing a running task frees a slot, and the next one must not start.
      pools.download.pause();
      pools.prefetch.pause();
      await recording;
      await persist.flush();
      persist.disarm();
      closing = true;
    },

    nameTask(id, raw) {
      const t = get().tasks[id];
      const c = jobs.get(id);
      if (t?.status !== 'awaiting-name' || !c) return;
      const name = sanitizeName(raw) || null;
      c.job = { ...c.job, output: name ? { name } : { hash: urlHash8(t.url) }, live: !!t.meta.isLive };
      plan(id, segmentsOf(c));
      const then = c.pickFirst ? 'awaiting-format' : 'queued';
      set({ naming: get().naming.filter((x) => x !== id) });
      dispatch(id, { type: 'named', name, then });
      admit(id);
    },

    chooseFormat(id, choice) {
      const t = get().tasks[id];
      const c = jobs.get(id);
      if (!c || !t?.streams || (t.status !== 'queued' && t.status !== 'awaiting-format')) return false;
      c.job = { ...c.job, choice };
      const kind = kindOfChoice(choice);
      const outputDir = kind === t.kind ? c.paths.outputDir : dirFor(kind, get().settings);
      if (outputDir !== c.paths.outputDir) {
        dropTemp(id);
        c.paths = { ...c.paths, outputDir };
        prepareTemp(id);
      }
      const segments = segmentsOf(c);
      const requested = requestedOf(choice, t.streams);
      const sizeBytes = estimateSize(choice, findVideo(t.streams, choice.video), findAudio(t.streams, choice.audio), t.meta.durationSec);
      plan(id, segments);
      dispatch(id, { type: 'choose', choice, kind, plan: planStages(planArgsOf(segments), requested), requested, sizeBytes });
      return true;
    },

    retryNow(id) {
      if (get().tasks[id]?.status === 'waiting-retry') requeueWith(id, {});
    },

    skipMissing(id) {
      if (get().tasks[id]?.status === 'waiting-retry') requeueWith(id, { skipMode: true });
    },

    relinkId: null,
    openRelink: (id) => set({ relinkId: get().tasks[id]?.status === 'failed' ? id : null }),
    closeRelink: () => set({ relinkId: null }),

    replaceUrl(id, raw, headers) {
      const t = get().tasks[id];
      const c = jobs.get(id);
      if (t?.status !== 'failed' || !c) return msg('relink.notNow');
      const url = raw.trim() || t.url;
      if (normalizeUrl(url) === null) return msg('relink.needHttp');
      const others = Object.values(get().tasks).filter((x) => x.id !== id);
      if (url !== t.url && findDuplicate(url, others)) return DUPLICATE_TOAST;
      // The -o was fixed at paste time (hash of the first link or the typed name), so the new link continues the same .part.
      c.job = { ...c.job, url, headers };
      dispatch(id, { type: 'relink', url });
      set({ relinkId: null });
      requeueWith(id, {});
      return null;
    },

    async stopLive(id) {
      const t = get().tasks[id];
      if (t?.status !== 'running' || !t.meta.isLive) return;
      try {
        if (!(await platform.runner.stop(id))) get().showToast(msg('toast.recordingEnded'));
      } catch (e) {
        get().showToast(msg('toast.recordingNotStopped', { why: errText(e) }));
      }
    },

    redownload(id) {
      const t = get().tasks[id];
      if (t?.status === 'done' && t.incomplete) requeueWith(id, { fresh: true });
    },

    async fillGaps(id) {
      const t = get().tasks[id];
      const file = t?.files[t.files.length - 1];
      const temp = tempOf(id);
      if (t?.status !== 'awaiting-gap' || !file || !temp) return;
      try {
        await platform.files.discardGapOutput(file, temp);
      } catch (e) {
        get().showToast(msg('toast.cannotRefill', { why: errText(e) }));
        return;
      }
      if (get().tasks[id]?.status === 'awaiting-gap') requeueWith(id, {});
    },

    acceptGaps(id) {
      if (get().tasks[id]?.status === 'awaiting-gap') dispatch(id, { type: 'gap-accepted', at: Date.now() });
    },

    collectionToList(id) {
      const t = get().tasks[id];
      const c = jobs.get(id);
      if (t?.status !== 'awaiting-collection' || !c || get().newList) return;
      const title = t.collection?.title;
      const name = title ? { name: freeName(title, Object.values(get().lists).map((l) => l.name)) } : {};
      get().openNewList({ draft: { ...name, presetId: presetFor(get(), c.preset.id).id, urls: t.url }, replaces: id });
    },

    downloadCollection(id) {
      const c = jobs.get(id);
      if (get().tasks[id]?.status !== 'awaiting-collection' || !c) return;
      c.wholeCollection = true;
      dispatch(id, { type: 'requeue' });
      enqueueDownload(id, segmentsOf(c), false);
    },

    seenQueue: [],

    discard(id) {
      const t = get().tasks[id];
      if (!t || !CANCELLABLE.has(t.status) || !get().order.includes(id)) return;
      quiet.add(id);
      get().cancel(id);
    },

    skipSeen(id) {
      if (get().tasks[id]?.status === 'awaiting-dup') get().discard(id);
    },

    skipAllSeen() {
      for (const id of get().seenQueue) get().skipSeen(id);
    },

    downloadAgain(id) {
      const c = jobs.get(id);
      if (get().tasks[id]?.status !== 'awaiting-dup' || !c) return;
      c.job = { ...c.job, forceOverwrites: true };
      plan(id, segmentsOf(c));
      set({ seenQueue: get().seenQueue.filter((x) => x !== id) });
      dispatch(id, { type: 'seen-again' });
      admit(id);
    },

    nameAllDefault() {
      for (const id of get().naming) get().nameTask(id, '');
    },

    setDraft: (draftUrl) => set({ draftUrl }),

    submitDraft() {
      if (get().addFromText(get().draftUrl) > 0) set({ draftUrl: '' });
    },

    retryTask(id) {
      const t = get().tasks[id];
      if (t?.status !== 'failed' || !t.segments) return;
      const { segments } = t;
      dispatch(id, { type: 'requeue' });
      enqueueDownload(id, segments, false);
    },

    retryAllFailed() {
      for (const id of get().order) if (canRetry(get().tasks[id])) get().retryTask(id);
    },

    dropJobTemp(job) {
      const dir = tempDir(readJob(job));
      if (dir === null || [...jobs.values()].some((c) => tempDir(c) === dir)) return false;
      removeTemp(dir);
      return true;
    },

    openFile(id) {
      const file = doneFile(id);
      if (file) platform.shell.openPath(file).catch((e) => get().showToast(msg('toast.fileNotOpened', { why: errText(e) })));
    },

    revealFile(id) {
      const file = doneFile(id);
      if (file) platform.shell.revealInFolder(file).catch((e) => get().showToast(msg('toast.folderNotOpened', { why: errText(e) })));
    },

    retryFromHistory(h, job, list) {
      const { paths, settings } = get();
      if (!paths) return false;
      const same = findDuplicate(h.url, Object.values(get().tasks));
      if (same) {
        if (same.status === 'failed' && jobs.get(same.id)?.replaces === h.id) get().retryTask(same.id);
        else return get().showToast(DUPLICATE_TOAST), false;
        return true;
      }
      const old = list ? null : readJob(job);
      const c = old ?? jobCtxFor(h.url, list ? presetFor(get(), list.presetId) : presetOfRow(get(), h), settings, paths).ctx;
      c.pickFirst = false;
      c.replaces = h.id;
      c.listId = list?.id;
      if (list) {
        c.preset = { ...c.preset, opts: { ...c.preset.opts, outputTemplate: LIST_TEMPLATE } };
        c.job = { ...c.job, output: undefined };
      }
      // The folder stays the one its .part is in; the app's own folders may have moved.
      c.paths = { bin: paths.bin, cache: paths.cache, archivesDir: paths.archives, outputDir: list?.outputDir ?? c.paths.outputDir };

      const id = `t${++seq}`;
      const segments = segmentsOf(c);
      const planArgs = planArgsOf(segments);
      const { choice, output } = c.job;
      const fresh = createTask({
        id,
        url: c.job.url,
        presetId: c.preset.id,
        custom: customOf(c.preset),
        kind: choice ? kindOfChoice(choice) : kindOfPreset(c.preset.base),
        pickFirst: false,
        prefetch: settings.prefetch,
        skipMode: !!c.job.skipMissing,
        plan: planStages(planArgs),
        now: Date.now(),
      });
      const task: Task = {
        ...fresh,
        choice: choice ?? null,
        singleConn: !!c.job.singleConn,
        outputName: output && 'name' in output ? output.name : null,
        meta: { ...fresh.meta, title: h.title ?? undefined, uploader: h.uploader ?? undefined, thumbnail: h.thumbnail ?? undefined },
      };
      jobs.set(id, c);
      set({ tasks: { ...get().tasks, [id]: task }, order: [...get().order, id] });
      if (settings.prefetch) enqueuePrefetch(id, task.url, c.preset, c.paths, planArgs, !!choice);
      enqueueDownload(id, segments, false);
      return true;
    },

    clearFinished() {
      const { tasks, order } = get();
      const gone = new Set(order.filter((id) => tasks[id]?.status === 'done' || tasks[id]?.status === 'failed'));
      if (gone.size === 0) return;
      for (const id of gone) jobs.delete(id);
      const without = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([id]) => !gone.has(id)));
      set({ tasks: without(tasks), playlists: without(get().playlists), order: order.filter((id) => !gone.has(id)) });
    },

    addFromText(text) {
      const { paths, settings } = get();
      if (!paths) throw new Error('the app has not booted yet');
      const { urls } = extractUrls(text);
      if (urls.length === 0) {
        if (text.trim()) get().showToast(NO_URL_TOAST);
        return 0;
      }
      let duplicate = false;
      let added = 0;
      const pages = urls.filter(isListPage);
      if (pages.length > 0 && get().openListPages(pages)) added += pages.length;
      for (const url of urls) {
        if (isListPage(url)) continue;
        // All tasks, not just `order`: a cancelled task whose process has not ended still owns its .part file.
        if (findDuplicate(url, Object.values(get().tasks))) {
          duplicate = true;
          continue;
        }
        const id = `t${++seq}`;
        const { ctx, kind, direct } = jobCtxFor(url, presetFor(get(), settings.queuePresetId), settings, paths);
        const { preset, pickFirst, autoSkip, paths: argPaths } = ctx;
        jobs.set(id, ctx);
        const segments = segmentsOf(ctx);
        const planArgs = planArgsOf(segments);
        const task = createTask({
          id,
          url,
          presetId: preset.id,
          custom: customOf(preset),
          kind,
          pickFirst,
          prefetch: settings.prefetch,
          direct,
          skipMode: autoSkip,
          plan: planStages(planArgs),
          now: Date.now(),
        });
        set({ tasks: { ...get().tasks, [id]: task }, order: [...get().order, id] });
        // Picking first forces a prefetch even with prefetch off: the picker needs the format list.
        if (settings.prefetch || pickFirst) enqueuePrefetch(id, url, preset, argPaths, planArgs, pickFirst);
        if (pickFirst) get().lookupPlaylist(id);
        // Held until history says this source is new; a direct link is named only after that (round6 D1).
        enqueueDownload(id, segments, true);
        void checkHistory(id, { urlKey: urlKey(url) }).then((seen) => seen || admit(id));
        added++;
      }
      if (duplicate) get().showToast(DUPLICATE_TOAST);
      return added;
    },

    cancel(id) {
      const t = get().tasks[id];
      if (!t || !CANCELLABLE.has(t.status) || !get().order.includes(id)) return;
      set({
        order: get().order.filter((x) => x !== id),
        naming: get().naming.filter((x) => x !== id),
        seenQueue: get().seenQueue.filter((x) => x !== id),
        ...(get().picker?.taskId === id ? { picker: null } : {}),
      });
      // Prefetch first: if it was only queued, it leaves synchronously and the download's settle can toast right away.
      pools.prefetch.cancel(prefetchId(id));
      pools.prefetch.cancel(playlistJobId(id));
      pools.download.cancel(id);
      if (checking.has(id)) {
        checkCancelled.add(id);
        void platform.runner.cancel(`${id}:check`);
      }
      // Without a pool entry or a process, nothing else will settle it.
      if (t.status === 'waiting-retry' || t.status === 'awaiting-collection') {
        clearTimer(id);
        dispatch(id, { type: 'settled', settled: { kind: 'removed' }, at: Date.now() });
      }
    },
  };
};
