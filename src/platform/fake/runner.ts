import type { RunEvent } from '../../shared/events';
import type { RunnerApi } from '../types';
import { type Clock, play, realClock } from './clock';
import { createFakeFiles, type FakeFiles, factsOfDownload } from './files';
import { liveSeconds, missingIsolation, probeScript, remuxScript, script, unscriptedMode } from './scripts';

interface Job {
  stop: () => void;
  cancelled: boolean;
}

export function createFakeRunner(clock: Clock = realClock, files: FakeFiles = createFakeFiles()): RunnerApi {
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
      if (tool === 'ffprobe') lines = probeScript(args, files.facts);
      else if (tool === 'ffmpeg') lines = remuxScript(args, files.facts);
      else {
        const missing = missingIsolation(args);
        if (missing) throw `fake runner: args lack ${missing} (ADR-0003)`;
        const mode = unscriptedMode(args);
        if (mode) throw `fake runner: ${mode} is not scripted yet`;
        lines = script(args);
      }

      const finish = (ev: RunEvent) => {
        jobs.delete(id);
        onEvent(ev);
      };
      const url = args[args.length - 1];
      const skipped = { count: 0 };
      // What fake ffprobe will later see for the file this download wrote.
      const record = (text: string) => {
        if (text.includes('Skipping fragment')) skipped.count++;
        if (!text.startsWith('DLPFILE|')) return;
        const path = text.slice('DLPFILE|'.length);
        const facts = factsOfDownload(url, path, { skipped: skipped.count > 0, liveSec: url.includes('livestream') ? liveSeconds(args) : undefined });
        if (facts) files.facts.set(path, facts);
      };
      const steps = lines.map(({ delay, ev }) => ({
        delay,
        run: () => {
          if (ev.type === 'exit') return finish(ev);
          if (tool === 'yt-dlp') record(ev.text);
          onEvent(ev);
        },
      }));
      const job: Job = { stop: () => {}, cancelled: false };
      const stopScript = play(clock, steps);
      // Like the real Runner, the exit of a cancelled job arrives after cancel() returns.
      job.stop = () => {
        stopScript();
        play(clock, [{ delay: 0, run: () => finish({ type: 'exit', code: 1, cancelled: true }) }]);
      };
      jobs.set(id, job);
    },

    cancel,

    async cancelAll() {
      const results = await Promise.all([...jobs.keys()].map(cancel));
      return results.filter(Boolean).length;
    },
  };
}
