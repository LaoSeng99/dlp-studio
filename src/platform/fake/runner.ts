import type { RunEvent } from '../../shared/events';
import type { RunnerApi } from '../types';
import { createFakeArchive, type FakeArchive, listIdOf } from './archive';
import { type Clock, play, realClock } from './clock';
import { createFakeFiles, type FakeFiles, factsOfDownload } from './files';
import { listScript, liveSeconds, liveStopTail, missingIsolation, probeScript, remuxScript, type ScriptLine, script, unscriptedMode } from './scripts';

interface Job {
  stop: () => void;
  cancelled: boolean;
  /** Live recordings only: what Ctrl+C does, i.e. finish and save. */
  saveLive?: () => void;
}

export function createFakeRunner(clock: Clock = realClock, files: FakeFiles = createFakeFiles(), archive: FakeArchive = createFakeArchive()): RunnerApi {
  const jobs = new Map<string, Job>();

  const cancel = async (id: string): Promise<boolean> => {
    const job = jobs.get(id);
    if (!job || job.cancelled) return false;
    job.cancelled = true;
    job.stop();
    return true;
  };

  return {
    async run(id, args, onEvent, tool = 'yt-dlp') {
      if (jobs.has(id)) throw `duplicate job id: ${id}`;
      let lines;
      const archiveArg = args[args.indexOf('--download-archive') + 1];
      const listId = args.includes('--download-archive') ? listIdOf(archiveArg) : null;
      if (tool === 'ffprobe') lines = probeScript(args, files.facts);
      else if (tool === 'ffmpeg') lines = remuxScript(args, files.facts);
      else {
        const missing = missingIsolation(args);
        if (missing) throw `fake runner: args lack ${missing} (ADR-0003)`;
        const mode = unscriptedMode(args);
        if (mode) throw `fake runner: ${mode} is not scripted yet`;
        const url = args[args.length - 1] ?? '';
        // Only list syncs pass -i.
        if (args.includes('-i')) lines = listScript(args, { archived: archive.lines.get(listId ?? '') ?? [], onDisk: (p) => files.facts.has(p) });
        else lines = script(args, { healed: url.includes('heal') && files.refilled.has(url) });
      }

      const finish = (ev: RunEvent) => {
        if (jobs.get(id) === job) jobs.delete(id);
        onEvent(ev);
      };
      const url = args[args.length - 1];
      const skipped = { count: 0 };
      let archiveLine: string | null = null;
      // What fake ffprobe will later see for the file this download wrote.
      const record = (text: string) => {
        if (text.includes('Skipping fragment')) skipped.count++;
        if (text.startsWith('DLPMETA|') && listId) {
          const m = JSON.parse(text.slice('DLPMETA|'.length));
          archiveLine = `${String(m.extractor_key).toLowerCase()} ${m.id}`;
        }
        if (!text.startsWith('DLPFILE|')) return;
        if (listId && archiveLine) void archive.add(listId, [archiveLine]);
        const path = text.slice('DLPFILE|'.length);
        const facts = factsOfDownload(url, path, { skipped: skipped.count > 0, liveSec: url.includes('livestream') ? liveSeconds(args) : undefined });
        if (facts) files.facts.set(path, facts);
        // Like yt-dlp, kept fragments land in the -P temp: folder (spike "-P temp" in stage3-io.md).
        const temp = args.find((a) => a.startsWith('temp:'))?.slice('temp:'.length);
        if (args.includes('--keep-fragments') && temp) files.kept.set(path, `${temp}|${url}`);
      };
      const steps = (ls: ScriptLine[]) =>
        ls.map(({ delay, ev }) => ({
          delay,
          run: () => {
            if (ev.type === 'exit') return finish(ev);
            if (tool === 'yt-dlp') record(ev.text);
            onEvent(ev);
          },
        }));
      const job: Job = { stop: () => {}, cancelled: false };
      let halt = play(clock, steps(lines));
      // Like the real Runner, the exit of a cancelled job arrives after cancel() returns.
      job.stop = () => {
        halt();
        play(clock, [{ delay: 0, run: () => finish({ type: 'exit', code: 1, cancelled: true }) }]);
      };
      if (tool === 'yt-dlp' && url.includes('livestream')) {
        job.saveLive = () => {
          halt();
          halt = play(clock, steps(liveStopTail(args)));
        };
      }
      jobs.set(id, job);
    },

    cancel,

    async stop(id) {
      const job = jobs.get(id);
      if (!job?.saveLive || job.cancelled) return false;
      job.saveLive();
      job.saveLive = undefined;
      return true;
    },

    /** Like Rust's, resolves with the ids free again; the cancelled exits still arrive afterwards. */
    async cancelAll() {
      const ids = [...jobs.keys()];
      const results = await Promise.all(ids.map(cancel));
      for (const id of ids) jobs.delete(id);
      return results.filter(Boolean).length;
    },
  };
}
