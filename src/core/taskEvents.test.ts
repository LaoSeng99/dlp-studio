import { describe, expect, it } from 'vitest';
import { planStages } from './stage';
import { createTask } from './task';
import { eventsOfLine, planArgsOf } from './taskEvents';

const ARGS = ['-f', 'bv+ba'];
const t = createTask({ id: 't1', url: 'https://example.com/v', presetId: 'video-best', kind: 'video', pickFirst: false, prefetch: false, plan: planStages(ARGS), now: 0 });
const types = (text: string, stream: 'stdout' | 'stderr') => eventsOfLine(text, stream, t, ARGS).events.map((e) => e.type);

describe('eventsOfLine', () => {
  it('a progress line on stderr is progress, not stderr text', () => {
    expect(types('DLP|137|{"status":"downloading","downloaded_bytes":1,"total_bytes":2}', 'stderr')).toEqual(['progress']);
  });

  it('plain log text goes to stderrTail only from stderr', () => {
    expect(types('ERROR: boom', 'stderr')).toEqual(['stderr']);
    expect(types('[info] something', 'stdout')).toEqual([]);
  });

  it('a postprocess start becomes a stage event', () => {
    expect(eventsOfLine('DLPPP|{"status":"started","postprocessor":"Merger"}', 'stdout', t, ARGS).events).toEqual([
      { type: 'stage', stage: { kind: 'postprocess', name: 'Merger' } },
    ]);
  });

  it('planArgsOf keeps only the scene and opts segments', () => {
    expect(planArgsOf([{ tag: 'iso', args: ['--ignore-config'] }, { tag: 'scene', args: ['-x'] }, { tag: 'opts', args: ['-N', '4'] }, { tag: 'url', args: ['u'] }])).toEqual(['-x', '-N', '4']);
  });
});
