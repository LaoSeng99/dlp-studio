import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { flatten } from '../../core/args/build';
import { dataRootOf, displayTokens, type DisplayToken, freshTokens, psQuote, type ToolName } from '../../core/args/display';
import type { Segment } from '../../core/args/types';
import { useT } from '../../i18n/react';
import type { MsgKey } from '../../shared/msg';
import s from './CommandCode.module.css';

const FOLDED: Partial<Record<Segment['tag'], MsgKey>> = { iso: 'command.foldedIso', io: 'command.foldedIo' };
const TAG_CLASS: Partial<Record<Segment['tag'], string>> = { iso: s.iso, scene: s.scene, url: s.url };

/** The args as chips, coloured by where they come from (style.md §2). `list` also marks the ones only a list has. */
export function CommandCode({ tool, segments, bin, flash = false, list = false, preset, className }: {
  tool: ToolName;
  segments: Segment[];
  bin: string;
  flash?: boolean;
  list?: boolean;
  /** The preset editor's view: fixed args fold into `×N`; `liveOnly` are args only a live stream gets. */
  preset?: { liveOnly: string[] };
  className?: string;
}) {
  const { t } = useT();
  const tokens = displayTokens(segments, { dataRoot: dataRootOf(bin) });
  const fresh = useFresh(segments, flash);
  const box = useRef<HTMLDivElement>(null);
  // The editor shows three lines, so an arg that just changed may flash out of sight.
  useLayoutEffect(() => {
    const el = box.current;
    const chg = preset && fresh.size > 0 && el?.querySelector(`.${s.chg}`);
    if (el && chg) el.scrollTop += chg.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight / 3;
  }, [fresh]);
  return (
    <div ref={box} className={className ? `${s.code} ${className}` : s.code}>
      <span>{tool}</span>
      {preset && segments.filter((x) => FOLDED[x.tag]).map((x) => (
        <span key={x.tag} className={s.iso} title={x.args.map(psQuote).join(' ')}>
          {t(FOLDED[x.tag]!)} ×{x.args.length}
        </span>
      ))}
      {tokens.map((tk, i) =>
        preset && FOLDED[tk.tag] ? null : (
          <Fragment key={`${i}:${tk.text}`}>
            {preset && tk.tag === 'url' && preset.liveOnly.map((a) => (
              <span key={a} className={s.live} title={t('command.liveOnlyTitle')}>
                {a}
                <small>{t('command.liveOnly')}</small>
              </span>
            ))}
            <span className={[classOf(tk, list, !!preset), fresh.has(i) ? s.chg : ''].filter(Boolean).join(' ') || undefined} title={tk.full ?? undefined}>
              {tk.text}
            </span>
          </Fragment>
        ),
      )}
    </div>
  );
}

const classOf = (tk: DisplayToken, list: boolean, preset: boolean) =>
  list && tk.tag === 'mode' ? s.list : preset && tk.tag === 'opts' ? s.scene : TAG_CLASS[tk.tag];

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
