import { useState } from 'react';
import { flatten } from '../../core/args/build';
import { dataRootOf, displayTokens, freshTokens, type ToolName } from '../../core/args/display';
import type { Segment } from '../../core/args/types';
import s from './CommandCode.module.css';

const TAG_CLASS: Partial<Record<Segment['tag'], string>> = { iso: s.iso, scene: s.scene, url: s.url };

/** The args as chips, coloured by where they come from (style.md §2). `list` also marks the ones only a list has. */
export function CommandCode({ tool, segments, bin, flash = false, list = false, className }: {
  tool: ToolName;
  segments: Segment[];
  bin: string;
  flash?: boolean;
  list?: boolean;
  className?: string;
}) {
  const tokens = displayTokens(segments, { dataRoot: dataRootOf(bin) });
  const fresh = useFresh(segments, flash);
  return (
    <div className={className ? `${s.code} ${className}` : s.code}>
      <span>{tool}</span>
      {tokens.map((tk, i) => (
        <span
          key={`${i}:${tk.text}`}
          className={[list && tk.tag === 'mode' ? s.list : TAG_CLASS[tk.tag], fresh.has(i) ? s.chg : ''].filter(Boolean).join(' ') || undefined}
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
