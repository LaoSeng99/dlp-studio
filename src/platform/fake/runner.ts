import type { RunEvent } from '../../shared/events';
import type { RunnerApi } from '../types';
import { type Clock, play, realClock } from './clock';
import { downloadScript, missingIsolation, unscriptedMode } from './scripts';

interface Job {
  stop: () => void;
  cancelled: boolean;
}

export function createFakeRunner(clock: Clock = realClock): RunnerApi {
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
      if (tool !== 'yt-dlp') throw `fake runner: unsupported tool ${tool}`;
      const missing = missingIsolation(args);
      if (missing) throw `fake runner: args lack ${missing} (ADR-0003)`;
      const mode = unscriptedMode(args);
      if (mode) throw `fake runner: ${mode} is not scripted yet`;
      if (jobs.has(id)) throw `duplicate job id: ${id}`;

      const finish = (ev: RunEvent) => {
        jobs.delete(id);
        onEvent(ev);
      };
      const steps = downloadScript(args).map(({ delay, ev }) => ({
        delay,
        run: () => (ev.type === 'exit' ? finish(ev) : onEvent(ev)),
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
