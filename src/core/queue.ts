import { type Msg, msg, type MsgKey } from '../shared/msg';
import { SCENES } from './args/presets';
import type { SceneId } from './args/types';
import { fmtClock, fmtSize } from './fmt';
import type { Node, StagePlan } from './stage';
import type { Task, TaskStatus } from './task';

export interface QueueSections {
  active: string[];
  finished: string[];
}

const ACTIVE_RANK: Partial<Record<TaskStatus, number>> = { running: 0, 'waiting-retry': 1, 'awaiting-gap': 1, 'awaiting-dup': 2, 'awaiting-collection': 2, 'awaiting-name': 2, 'awaiting-format': 2, queued: 3 };

/** Active cards sort by status (mock render()), then by paste order; finished cards keep paste order. */
export function queueSections(tasks: Record<string, Task>, order: string[]): QueueSections {
  const active: string[] = [];
  const finished: string[] = [];
  for (const id of order) {
    const t = tasks[id];
    if (!t) continue;
    if (t.status in ACTIVE_RANK) active.push(id);
    else if (t.status === 'done' || t.status === 'failed') finished.push(id);
  }
  const rank = (id: string) => ACTIVE_RANK[tasks[id].status]!;
  active.sort((a, b) => rank(a) - rank(b));
  return { active, finished };
}

const BADGE: ReadonlySet<TaskStatus> = new Set(['running', 'queued', 'awaiting-format', 'waiting-retry']);

/** The nav badge (mock `badges()`): tasks still on their way. Ones waiting for the user's answer are not counted. */
export function badgeCount(tasks: Record<string, Task>, order: string[]): number {
  return order.reduce((n, id) => n + (tasks[id] && BADGE.has(tasks[id].status) ? 1 : 0), 0);
}

/** 1-based place among queued tasks, the order the download pool will start them in. null when not queued. */
export function queuePosition(tasks: Record<string, Task>, order: string[], id: string): number | null {
  if (tasks[id]?.status !== 'queued') return null;
  let n = 0;
  for (const x of order) {
    if (tasks[x]?.status === 'queued') n++;
    if (x === id) return n;
  }
  return null;
}

export type Kind = 'music' | 'video';
export type Qual = 'compat' | 'best';

const COMBOS: Record<string, [Kind, Qual]> = {
  'music-compat': ['music', 'compat'],
  'music-best': ['music', 'best'],
  'video-compat': ['video', 'compat'],
  'video-best': ['video', 'best'],
};

export const kindOfPreset = (base: SceneId): Kind => (base.startsWith('music') ? 'music' : 'video');

/** Which pills light up. A preset outside the 2×2 (recode, custom) lights none, as in the mock. */
export function pillsOf(presetId: string): { kind: Kind; qual: Qual } | null {
  const c = COMBOS[presetId];
  return c ? { kind: c[0], qual: c[1] } : null;
}

/** The preset a pill click selects. From outside the 2×2, the other half defaults to the preset's kind and compat. */
export function presetFromPill(currentId: string, currentBase: SceneId, pick: { kind: Kind } | { qual: Qual }): SceneId {
  const cur = pillsOf(currentId) ?? { kind: kindOfPreset(currentBase), qual: 'compat' as Qual };
  const next = { ...cur, ...pick };
  return `${next.kind}-${next.qual}` as SceneId;
}

/** A built-in preset's id is its base. */
export const baseOf = (t: Pick<Task, 'presetId' | 'custom'>): SceneId => t.custom?.base ?? (t.presetId as SceneId);

export const presetShort = (t: Pick<Task, 'presetId' | 'custom'>): Msg => t.custom?.name ?? SCENES[baseOf(t)].short;

/** Joined with ` · `: host, length and size, or a waiting line while the prefetch has not answered yet. */
export function cardSubtitle(t: Task): Msg[] {
  const m = t.meta;
  if (m.state === 'pending' && m.title === undefined) return [msg('card.fetchingMeta')];
  const out: Msg[] = t.host ? [t.host] : [];
  if (m.durationSec !== undefined) out.push(fmtClock(m.durationSec));
  if (m.sizeBytes !== undefined) out.push(m.sizeApprox ? msg('card.approx', { size: fmtSize(m.sizeBytes) }) : fmtSize(m.sizeBytes));
  return out;
}

/** The extension the preset ends with; null when yt-dlp keeps the source's (music-best). */
export function extOfPreset(base: SceneId): string | null {
  const a = SCENES[base].args;
  const flag = (f: string) => (a.includes(f) ? a[a.indexOf(f) + 1] : null);
  return flag('--merge-output-format') ?? flag('--recode-video') ?? flag('--audio-format');
}

/** What a direct link is called without a typed name: the title (or the URL's file stem) plus its hash. */
export function defaultStem(t: Task, hash: string): string {
  let stem = t.meta.title;
  if (stem === undefined) {
    try {
      const last = decodeURIComponent(new URL(t.url).pathname.split('/').pop() ?? '');
      stem = last.replace(/\.[^.]+$/, '') || t.host;
    } catch {
      stem = t.host;
    }
  }
  return `${stem}-${hash}`;
}

/** mock H1: a live recording has its own words. */
const LIVE_LABELS: Record<Node, MsgKey> = {
  start: 'stage.liveWait', video: 'stage.liveRecord', audio: 'stage.liveRecord', av: 'stage.liveRecord', pp: 'stage.liveEnd', done: 'stage.done',
};

export const nodeLabel = (n: Node, plan: StagePlan, live = false): Msg =>
  live ? msg(LIVE_LABELS[n]) : n === 'pp' ? plan.ppLabel : msg(`stage.${n}`);
