import { type ParsedLine, parseLine } from './runner/parse';
import { inferStage, planStages } from './stage';
import { metaFromDownload, type Task, type TaskEvent } from './task';

/** Only plain-log stderr lines reach stderrTail, so progress printed on stderr never replaces the Task. */
export function eventsOfLine(
  text: string,
  stream: 'stdout' | 'stderr',
  t: Task,
  planArgs: string[],
): { line: ParsedLine; events: TaskEvent[] } {
  const line = parseLine(text);
  const events: TaskEvent[] = [];
  switch (line.kind) {
    case 'log':
      if (stream === 'stderr') events.push({ type: 'stderr', line: text });
      break;
    case 'meta':
      events.push({ type: 'meta', meta: metaFromDownload(line.meta), source: 'download' });
      break;
    case 'formats':
      events.push({ type: 'formats', requested: line.formats, plan: planStages(planArgs, line.formats) });
      break;
    case 'progress':
      events.push({ type: 'progress' });
      break;
    case 'retry':
      events.push({ type: 'retry', fragment: line.fragment, attempt: line.attempt, max: line.max });
      break;
    case 'fragment-skip':
      events.push({ type: 'fragment-skip', index: line.index });
      break;
    case 'fragment-total':
      events.push({ type: 'fragment-total', count: line.count });
      break;
    case 'file':
      events.push({ type: 'file', path: line.path });
      break;
  }
  const stage = inferStage(line, { plan: t.plan, requested: t.requested });
  if (stage) events.push({ type: 'stage', stage });
  return { line, events };
}

/** The scene and opts segments are what planStages reads. */
export const planArgsOf = (segs: { tag: string; args: string[] }[]): string[] =>
  segs.filter((s) => s.tag === 'scene' || s.tag === 'opts').flatMap((s) => s.args);
