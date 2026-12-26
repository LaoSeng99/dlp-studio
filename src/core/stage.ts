import { type Msg, msg, type MsgKey } from '../shared/msg';
import type { ParsedLine, RequestedFormat } from './runner/parse';
import { nodeIndex, type Stage, type TaskStatus } from './task';

export type Node = 'start' | 'video' | 'audio' | 'av' | 'pp' | 'done';
type Stream = 'video' | 'audio' | 'av';

export interface StagePlan {
  nodes: Node[];
  ppLabel: Msg;
}

const PP_FLAGS = [
  '--recode-video', '--remux-video', '--embed-metadata', '--embed-thumbnail', '--embed-chapters',
  '--embed-subs', '--sponsorblock-remove', '--split-chapters',
];

const flagValue = (args: string[], flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};

function ppLabelOf(args: string[], merges: boolean): Msg {
  if (args.includes('-x')) return msg('stage.convert');
  if (args.includes('--recode-video')) return msg('stage.recode');
  if (merges) return msg('stage.merge');
  if (args.includes('--remux-video')) return msg('stage.remux');
  return msg('stage.process');
}

/** Which stream a requested format is. HLS often lacks codecs, so fall back to position: yt-dlp lists video first. */
export function streamOfFormat(f: RequestedFormat, i: number, count: number): Stream {
  if (count < 2) return f.vcodec === 'none' ? 'audio' : 'av';
  if (f.vcodec === 'none') return 'audio';
  if (f.acodec === 'none') return 'video';
  if (f.vcodec !== null && f.acodec !== null) return 'av';
  return i === 0 ? 'video' : 'audio';
}

/** `args` is scene plus opts. Without `requested` it guesses from `-f`; no `-f` is yt-dlp's default `bv*+ba/b`. */
export function planStages(args: string[], requested?: RequestedFormat[]): StagePlan {
  const extract = args.includes('-x');
  let streams: Stream[];
  if (extract) {
    streams = ['audio'];
  } else if (requested) {
    streams = requested.length === 0 ? ['av'] : requested.map((f, i) => streamOfFormat(f, i, requested.length));
  } else {
    const f = flagValue(args, '-f');
    streams = f === null || f.split('/')[0].includes('+') ? ['video', 'audio'] : ['av'];
  }
  const merges = streams.length > 1;
  const hasPp = merges || extract || PP_FLAGS.some((p) => args.includes(p));
  return { nodes: ['start', ...streams, ...(hasPp ? (['pp'] as const) : []), 'done'], ppLabel: ppLabelOf(args, merges) };
}

const SIDE_FILE = /\.(vtt|srt|ass|ssa|lrc|ttml|srv[123]|json3?|jpe?g|png|webp)$/i;

/** Returns the stage this line puts the task in, or null when it says nothing about stages. */
export function inferStage(line: ParsedLine, ctx: { plan: StagePlan; requested: RequestedFormat[] | null }): Stage | null {
  if (line.kind === 'postprocess') {
    return line.status === 'started' ? { kind: 'postprocess', name: line.postprocessor } : null;
  }
  if (line.kind === 'ffmpeg-progress') {
    // A live recording has only ffmpeg's stats lines (stage3-io.md live B); they mean its single stream is recording.
    const streams = ctx.plan.nodes.filter((n): n is Stream => n === 'video' || n === 'audio' || n === 'av');
    return streams.length === 1 ? { kind: 'download', stream: streams[0] } : null;
  }
  if (line.kind !== 'progress') return null;
  if (line.filename && SIDE_FILE.test(line.filename)) return null;

  const { requested, plan } = ctx;
  const streams = plan.nodes.filter((n): n is Stream => n === 'video' || n === 'audio' || n === 'av');
  if (requested && requested.length > 0) {
    const i = requested.findIndex((f) => f.formatId === line.formatId);
    if (i < 0) return null;
    return { kind: 'download', stream: streams.length === 1 ? streams[0] : streamOfFormat(requested[i], i, requested.length) };
  }
  return streams.length === 1 ? { kind: 'download', stream: streams[0] } : null;
}

const PP_LABELS: Record<string, MsgKey> = {
  Merger: 'pp.merge',
  ExtractAudio: 'pp.convert',
  Metadata: 'pp.metadata',
  EmbedThumbnail: 'pp.thumbnail',
  EmbedSubtitle: 'pp.subtitle',
  MoveFiles: 'pp.move',
  VideoConvertor: 'pp.recode',
  VideoRemuxer: 'pp.remux',
  SponsorBlock: 'pp.sponsor',
  ModifyChapters: 'pp.sponsor',
  SplitChapters: 'pp.chapters',
};

/** What it is doing right now: `Merging…`. */
export function postprocessLabel(name: string): Msg {
  const id = name.replace(/^FFmpeg/, '');
  if (id.startsWith('Fixup')) return msg('pp.fixup');
  return PP_LABELS[id] ? msg(PP_LABELS[id]) : msg('pp.other', { name: id });
}

/** `cur` is -1 when no node is lit; `past` counts the nodes drawn as finished. */
export function timelineState(plan: StagePlan, stage: Stage | null, status: TaskStatus): { cur: number; past: number; error: boolean } {
  if (status === 'done') return { cur: -1, past: plan.nodes.length, error: false };
  if (status !== 'running' && status !== 'failed' && status !== 'waiting-retry' && status !== 'awaiting-gap' && status !== 'awaiting-collection') return { cur: -1, past: 0, error: false };
  const i = Math.max(0, nodeIndex(plan, stage ?? { kind: 'starting' }));
  return { cur: i, past: i, error: status === 'failed' };
}
