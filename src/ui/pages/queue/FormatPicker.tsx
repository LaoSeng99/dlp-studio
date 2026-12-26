import { useEffect, useRef, useState } from 'react';
import { psQuote } from '../../../core/args/display';
import { fmtSize } from '../../../core/fmt';
import {
  type AudioOut, type AudioStream, choiceToSceneArgs, coerceContainer, comboWarning, type Container, containerAllowed, estimateSize,
  extOfChoice, findAudio, findVideo, type FormatChoice, initialChoice, isSurround, kindOfChoice, presetForChoice, recommend, sameChoice, type StreamSet, type Tag, type VideoStream,
} from '../../../core/formats';
import type { SceneId } from '../../../core/args/types';
import { kindOfPreset, baseOf } from '../../../core/queue';
import type { Task } from '../../../core/task';
import { t as tx, tr } from '../../../i18n';
import { Trans, useT } from '../../../i18n/react';
import { type Msg, msg, type MsgKey } from '../../../shared/msg';
import { useActions, useApp } from '../../../store/context';
import { presetFor } from '../../../store/slices/presets';
import c from '../../components/Card.module.css';
import { Button, Seg } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import s from './FormatPicker.module.css';

const TAGS: Record<Tag, MsgKey> = { small: 'picker.tagSmall', compat: 'picker.tagCompat', hq: 'picker.tagHq', slow: 'picker.tagSlow' };
const CONTAINERS: readonly (readonly [Container, string])[] = [['mp4', 'MP4'], ['mkv', 'MKV'], ['webm', 'WEBM']];
const OUTS: readonly (readonly [AudioOut, Msg])[] = [['keep', msg('picker.keepOriginal')], ['m4a', 'm4a'], ['mp3', 'MP3'], ['flac', 'FLAC'], ['opus', 'Opus']];

type Topic = VideoStream['codec'] | 'none' | 'a-opus' | 'a-aac' | 'a-other' | Container | `out-${AudioOut}`;

const approx = (n: number | null) => (n === null ? tx('picker.sizeUnknown') : tx('card.approx', { size: fmtSize(n) }));
const nameOf = (x: { name: string }) => (x.name ? ` ${x.name}` : '');
const codecName = (x: { name: string }) => x.name || tx('picker.unknownCodec');
const surround = (a: AudioStream) => (!isSurround(a) ? '' : a.channels === 6 ? ' 5.1' : a.channels === 8 ? ' 7.1' : ` ${tx('picker.channels', { n: a.channels! })}`);
const audioText = (a: AudioStream) => `${codecName(a)}${a.kbps === null ? '' : ` ${a.kbps}k`}${surround(a)}`;

function specOf(v: VideoStream | null, a: AudioStream | null): string {
  if (!v) return a ? audioText(a) : '';
  return `${v.res}${nameOf(v)}${a ? ` + ${audioText(a)}` : v.muxed ? tx('picker.ownAudioNote') : ''}`;
}

/** mock round2, the format picker. The store holds the task while this is open (components.md §2.8). */
export function FormatPicker() {
  // For everything below, which translates with the plain functions.
  useT();
  const id = useApp((a) => a.picker?.taskId);
  const t = useApp((a) => (id ? a.tasks[id] : undefined));
  return t?.streams ? <Picker key={t.id} t={t} streams={t.streams} /> : null;
}

function Picker({ t, streams }: { t: Task; streams: StreamSet }) {
  const { applyPicker, closePicker, playlistToList } = useActions();
  const base = baseOf(t);
  const start = initialChoice(streams, base);
  const [draft, setDraft] = useState<FormatChoice | null>(() => t.choice ?? start);
  const [scope, setScope] = useState<Scope>('one');
  // Untouched, the preset it was pasted with says more than the nearest built-in one.
  const listPreset = useApp((a) => presetFor(a, draft && !(start && sameChoice(draft, start)) ? presetForChoice(draft) : t.presetId));
  const [tab, setTab] = useState<'rec' | 'diy'>(t.choice && t.choice.rec < 0 ? 'diy' : 'rec');
  if (!draft) return null;

  const v = findVideo(streams, draft.video);
  const a = findAudio(streams, draft.audio);
  const warn = comboWarning(draft, v, a);
  const ext = extOfChoice(draft, a);
  const moved = kindOfChoice(draft) !== kindOfPreset(base);
  const args = choiceToSceneArgs(draft).map(psQuote).join(' ');

  return (
    <Modal
      title={tx('picker.title', { name: t.outputName ?? t.meta.title ?? t.host })}
      sub={tx('picker.sub')}
      width={760}
      onClose={closePicker}
      lead={<div className={s.lead}>{t.meta.thumbnail && <img src={t.meta.thumbnail} alt="" />}</div>}
      tabs={
        <>
          <PlaylistRow id={t.id} scope={scope} onChange={setScope} />
          <div className={s.tabs} role="tablist">
            {(['rec', 'diy'] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {tx(`picker.${k}`)}
              </button>
            ))}
          </div>
        </>
      }
      foot={scope === 'all' ? (
        <>
          <div className={s.sum}>
            <b>{tx('picker.allWithPreset', { name: listPreset.name })}</b>
            <small>{tx('picker.allWithPresetSub')}</small>
          </div>
          <Button variant="soft" onClick={closePicker}>
            {tx('common.cancel')}
          </Button>
          <Button onClick={() => playlistToList(listPreset.id)}>{tx('picker.newList')}</Button>
        </>
      ) : (
        <>
          <div className={s.sum}>
            <b>
              {specOf(v, a)}
              {ext && ` → ${kindOfChoice(draft) === 'music' ? `.${ext}` : ext.toUpperCase()}`} · {approx(estimateSize(draft, v, a, t.meta.durationSec))}
              {moved && ` · ${tx(kindOfChoice(draft) === 'music' ? 'picker.toMusic' : 'picker.toVideo')}`}
            </b>
            <code title={args}>{args}</code>
          </div>
          <Button variant="soft" onClick={closePicker}>
            {tx('common.cancel')}
          </Button>
          <Button onClick={() => applyPicker(draft)}>{tx(t.status === 'awaiting-format' ? 'picker.start' : 'picker.apply')}</Button>
        </>
      )}
    >
      {tab === 'rec' ? (
        <Recs streams={streams} base={base} draft={draft} durationSec={t.meta.durationSec} onPick={setDraft} />
      ) : (
        <Diy streams={streams} draft={draft} onChange={setDraft} />
      )}
      {warn && <div className={s.warn}>{tr(warn)}</div>}
    </Modal>
  );
}

type Scope = 'one' | 'all';

/** round3 F2: the link names a playlist besides the video. Gone again when the lookup finds none. */
function PlaylistRow({ id, scope, onChange }: { id: string; scope: Scope; onChange(v: Scope): void }) {
  const p = useApp((a) => a.playlists[id]);
  if (!p || p.state === 'none') return null;
  if (p.state === 'loading') {
    return (
      <div className={s.plist}>
        <i className={c.mini} />
        {tx('picker.lookingUp')}
      </div>
    );
  }
  const all = p.count === null ? tx('picker.all') : tx('picker.allOf', { count: p.count });
  return (
    <div className={s.plist}>
      <Icon name="list" />
      <span title={p.name}>{tx('picker.inPlaylist', { name: p.name })}</span>
      <Seg label={tx('picker.scope')} value={scope} options={[['one', tx('picker.one')], ['all', all]]} onChange={onChange} />
    </div>
  );
}

const Tags = ({ tags }: { tags: readonly Tag[] }) => (
  <span className={s.tags}>
    {tags.map((x) => (
      <span key={x} className={`${s.tag} ${s[x]}`}>
        {tx(TAGS[x])}
      </span>
    ))}
  </span>
);

const REC_TAGS: readonly (readonly Tag[])[] = [['compat'], ['hq'], ['small'], ['hq', 'small']];

function whyOf(c: FormatChoice, v: VideoStream | null, a: AudioStream | null): string {
  if (c.rec === 0) return tx(v?.muxed ? 'picker.whyCompatMuxed' : 'picker.whyCompat');
  if (c.rec === 1) return tx(v?.muxed ? 'picker.whyBestMuxed' : 'picker.whyBest');
  if (c.rec === 2) return tx('picker.whySmall');
  if (c.audioOut === 'mp3') return tx('picker.whyMp3');
  return a?.name ? tx('picker.whyKeep', { codec: a.name }) : tx('picker.whyKeepUnknown');
}

function Recs({ streams, base, draft, durationSec, onPick }: { streams: StreamSet; base: SceneId; draft: FormatChoice; durationSec?: number; onPick(c: FormatChoice): void }) {
  return (
    <div className={s.recs} role="radiogroup" aria-label={tx('picker.rec')}>
      {recommend(streams, base).map((c) => {
        if (!c) return null;
        const v = findVideo(streams, c.video);
        const a = findAudio(streams, c.audio);
        const tags = [...(c.audioOut === 'mp3' ? (['compat'] as const) : REC_TAGS[c.rec]), ...(v?.tags.includes('slow') ? (['slow'] as const) : [])];
        return (
          <label key={c.rec} className={s.rec}>
            <input type="radio" name="rec" checked={draft.rec === c.rec} onChange={() => onPick(c)} />
            <b>{tr(c.label)}</b>
            <span className={s.spec}>
              {specOf(v, a)}
              {v && a && ` · ${c.container.toUpperCase()}`}
            </span>
            <span className={s.why}>
              {whyOf(c, v, a)} · {approx(estimateSize(c, v, a, durationSec))}
            </span>
            <Tags tags={tags} />
          </label>
        );
      })}
    </div>
  );
}

function Diy({ streams, draft, onChange }: { streams: StreamSet; draft: FormatChoice; onChange(c: FormatChoice): void }) {
  const [topic, setTopic] = useState<Topic | null>(null);
  const v = findVideo(streams, draft.video);
  const a = findAudio(streams, draft.audio);
  const muxed = !!v?.muxed;

  const change = (p: Partial<FormatChoice>) => {
    const next = { ...draft, ...p, rec: -1 };
    const nv = findVideo(streams, next.video);
    const na = findAudio(streams, next.audio);
    const label = nv ? `${nv.res}${nameOf(nv)}` : (na?.name ?? '');
    onChange({ ...next, container: coerceContainer(next.container, nv, na), label });
  };
  const about = (x: Topic) => ({ onMouseEnter: () => setTopic(x), onMouseLeave: () => setTopic(null) });
  const shownTopic: Topic = topic ?? v?.codec ?? 'none';

  // Opens on the current pick even when it sits far down the list.
  const cols = useRef<HTMLDivElement>(null);
  useEffect(() => {
    cols.current?.querySelectorAll('input:checked').forEach((x) => x.parentElement?.scrollIntoView({ block: 'nearest' }));
  }, []);

  const allowed = containerAllowed(v, a);
  const why: Partial<Record<Container, string>> = {
    ...(allowed.mp4 ? {} : { mp4: tx('picker.mp4Cannot') }),
    ...(allowed.webm ? {} : { webm: tx('picker.webmCannot') }),
  };

  return (
    <div className={s.cols} ref={cols}>
      <div>
        <div className={s.colh}>
          {tx('picker.videoStreams')}<span>{tx('picker.choices', { count: streams.video.length })}</span>
        </div>
        <div className={`${s.list} ${s.video}`} role="radiogroup" aria-label={tx('picker.videoStreams')}>
          {streams.video.map((x) => (
            <label key={x.id} className={s.row} {...about(x.codec)}>
              <input type="radio" name="video" checked={draft.video === x.id} onChange={() => change({ video: x.id })} />
              <i className={s.rd} />
              <span className={s.res}>{x.res}</span>
              <span className={s.codec}>{codecName(x)}</span>
              {x.muxed && <span className={`${s.tag} ${s.own}`}>{tx('picker.ownAudio')}</span>}
              <Tags tags={x.tags} />
              <span className={s.size}>{x.sizeBytes === null ? '' : approx(x.sizeBytes)}</span>
            </label>
          ))}
        </div>
        {streams.audio.length > 0 && (
          <label className={s.row} {...about('none')}>
            <input type="radio" name="video" checked={draft.video === null} onChange={() => change({ video: null })} />
            <i className={s.rd} />
            <span className={s.res}>—</span>
            {tx('picker.noVideo')}
          </label>
        )}
      </div>
      <div>
        <div className={s.colh}>
          {tx('picker.audioStreams')}<span>{tx('picker.choices', { count: streams.audio.length })}</span>
        </div>
        {streams.audio.length === 0 && <div className={`${s.none} ${s.off}`}>{tx(muxed ? 'picker.audioInVideo' : 'picker.noAudio')}</div>}
        <div className={`${s.list} ${s.audio}`} role="radiogroup" aria-label={tx('picker.audioStreams')}>
          {streams.audio.map((x) => (
            <label key={x.id} className={s.row} {...about(`a-${x.codec}`)}>
              <input type="radio" name="audio" checked={draft.audio === x.id} onChange={() => change({ audio: x.id })} />
              <i className={s.rd} />
              <span className={s.codec}>{codecName(x)}</span>
              {(x.kbps !== null || isSurround(x)) && <span>{x.kbps !== null && `${x.kbps} kbps`}{surround(x)}</span>}
              <Tags tags={x.tags} />
              <span className={s.size}>{x.sizeBytes === null ? '' : approx(x.sizeBytes)}</span>
            </label>
          ))}
        </div>
        {draft.video === null ? (
          <div className={s.optrow}>
            {tx('picker.output')}
            <Seg label={tx('picker.outputFormat')} value={draft.audioOut} options={OUTS.map(([k, m]) => [k, tr(m)] as const)} onChange={(audioOut) => change({ audioOut })} onHover={(x) => setTopic(x && `out-${x}`)} />
          </div>
        ) : a ? (
          <div className={s.optrow}>
            {tx('picker.container')}
            <Seg label={tx('picker.container')} value={draft.container} options={CONTAINERS} disabled={why} onChange={(container) => change({ container })} onHover={setTopic} />
          </div>
        ) : (
          <div className={`${s.optrow} ${s.off}`}>{tx('picker.containerBySite')}</div>
        )}
        <div className={s.explain}>
          <Trans k="explain.line" values={{ title: msg(`explain.${shownTopic}.title`), text: msg(`explain.${shownTopic}.text`) }} />
        </div>
      </div>
    </div>
  );
}
