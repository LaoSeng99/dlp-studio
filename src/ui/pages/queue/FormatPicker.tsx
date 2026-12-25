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
import { useActions, useApp } from '../../../store/context';
import { presetFor } from '../../../store/slices/presets';
import c from '../../components/Card.module.css';
import { Button, Seg } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import s from './FormatPicker.module.css';

const TAGS: Record<Tag, string> = { small: '体积小', compat: '兼容好', hq: '画质/音质高', slow: '老电脑放不动' };
const CONTAINERS: readonly (readonly [Container, string])[] = [['mp4', 'MP4'], ['mkv', 'MKV'], ['webm', 'WEBM']];
const OUTS: readonly (readonly [AudioOut, string])[] = [['keep', '保留原始'], ['m4a', 'm4a'], ['mp3', 'MP3'], ['flac', 'FLAC'], ['opus', 'Opus']];

type Topic = VideoStream['codec'] | 'none' | 'a-opus' | 'a-aac' | 'a-other' | Container | `out-${AudioOut}`;
const EXPLAIN: Record<Topic, readonly [string, string]> = {
  av01: ['AV1', '最新的视频编码，同画质下体积最小。需要较新的显卡或手机芯片才能流畅播放，老电脑只能靠 CPU 解码，会卡。'],
  vp9: ['VP9', '体积比 H.264 小不少，浏览器和多数新电视都支持。老车机、老电视常常不认。'],
  avc1: ['H.264', '最老牌的编码，几乎所有设备和车机都能播。代价是同画质下体积最大。'],
  hevc: ['H.265', '体积比 H.264 小，新手机和新电视能播。浏览器和老设备不一定支持。'],
  vp8: ['VP8', '比较老的编码，画质和体积都不如 VP9。同分辨率有别的编码时不建议选。'],
  other: ['未知编码', '网站没有说明编码，能不能播要下载后才知道。'],
  none: ['不要视频', '只下载音轨，适合听歌、播客。'],
  'a-opus': ['Opus', '同样码率下音质最好、体积小。部分车机和老设备不支持。'],
  'a-aac': ['AAC（m4a）', '多数车机和苹果设备都能放，装 MP4 首选。标着 5.1 的是环绕声，部分车机会没有声音。'],
  'a-other': ['其他音频', '杜比之类的格式，要播放器或功放支持，只能装进 MKV。'],
  mp4: ['MP4', '兼容性最好的封装，最适合 H.264 + AAC。装 Opus 或 VP9 时部分老设备放不了。'],
  mkv: ['MKV', '什么编码都能装，永远不用转码。部分电视和车机不认 MKV。'],
  webm: ['WebM', '只能装 VP9 / AV1 + Opus，网页播放友好。'],
  'out-keep': ['保留原始', '不转码，原样保存，音质零损失。Opus 存成 .opus，AAC 存成 .m4a。'],
  'out-m4a': ['转成 m4a', '如果来源是 Opus，要重新编码一次，有一点损失，换来车机和苹果设备都能放。'],
  'out-mp3': ['转成 MP3', '所有设备都能放，但要重新编码一次，音质会再损失一点，体积也不会更小。'],
  'out-flac': ['转成 FLAC', 'FLAC 是无损格式，但网站提供的音频本身已经是有损的（Opus / AAC）。转成 FLAC 不会让音质变好，只会让文件变大好几倍。'],
  'out-opus': ['转成 Opus', '来源已经是 Opus 时等于不转。来源是 AAC 时要重新编码，一般没必要。'],
};

const approx = (n: number | null) => (n === null ? '大小未知' : `约 ${fmtSize(n)}`);
const nameOf = (x: { name: string }) => (x.name.startsWith('未知编码') ? '' : ` ${x.name}`);
const surround = (a: AudioStream) => (!isSurround(a) ? '' : a.channels === 6 ? ' 5.1' : a.channels === 8 ? ' 7.1' : ` ${a.channels} 声道`);
const audioText = (a: AudioStream) => `${a.name}${a.kbps === null ? '' : ` ${a.kbps}k`}${surround(a)}`;

function specOf(v: VideoStream | null, a: AudioStream | null): string {
  if (!v) return a ? audioText(a) : '';
  return `${v.res}${nameOf(v)}${a ? ` + ${audioText(a)}` : v.muxed ? '（自带音轨）' : ''}`;
}

/** mock round2 "选择规格". The store holds the task while this is open (components.md §2.8). */
export function FormatPicker() {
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
      title={`选择规格 · ${t.outputName ?? t.meta.title ?? t.host}`}
      sub="从预取的格式列表里选，不用再等一次解析"
      width={760}
      onClose={closePicker}
      lead={<div className={s.lead}>{t.meta.thumbnail && <img src={t.meta.thumbnail} alt="" />}</div>}
      tabs={
        <>
          <PlaylistRow id={t.id} scope={scope} onChange={setScope} />
          <div className={s.tabs} role="tablist">
            {([['rec', '推荐组合'], ['diy', '自己搭配']] as const).map(([k, text]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {text}
              </button>
            ))}
          </div>
        </>
      }
      foot={scope === 'all' ? (
        <>
          <div className={s.sum}>
            <b>整个播放列表用预设「{listPreset.name}」</b>
            <small>每个视频能选的规格不一样，所以按最接近的预设下载，下一步还能换</small>
          </div>
          <Button variant="soft" onClick={closePicker}>
            取消
          </Button>
          <Button onClick={() => playlistToList(listPreset.id)}>新建列表…</Button>
        </>
      ) : (
        <>
          <div className={s.sum}>
            <b>
              {specOf(v, a)}
              {ext && ` → ${kindOfChoice(draft) === 'music' ? `.${ext}` : ext.toUpperCase()}`} · {approx(estimateSize(draft, v, a, t.meta.durationSec))}
              {moved && ` · 存到${kindOfChoice(draft) === 'music' ? '音乐' : '视频'}文件夹`}
            </b>
            <code title={args}>{args}</code>
          </div>
          <Button variant="soft" onClick={closePicker}>
            取消
          </Button>
          <Button onClick={() => applyPicker(draft)}>{t.status === 'awaiting-format' ? '用这个规格开始' : '应用到这个任务'}</Button>
        </>
      )}
    >
      {tab === 'rec' ? (
        <Recs streams={streams} base={base} draft={draft} durationSec={t.meta.durationSec} onPick={setDraft} />
      ) : (
        <Diy streams={streams} draft={draft} onChange={setDraft} />
      )}
      {warn && <div className={s.warn}>{warn}</div>}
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
        正在查看播放列表…
      </div>
    );
  }
  const all = p.count === null ? '整个播放列表' : `整个播放列表 · ${p.count} 个`;
  return (
    <div className={s.plist}>
      <Icon name="list" />
      <span title={p.name}>这个链接在播放列表「{p.name}」里</span>
      <Seg label="下载范围" value={scope} options={[['one', '只下这个视频'], ['all', all]]} onChange={onChange} />
    </div>
  );
}

const Tags = ({ tags }: { tags: readonly Tag[] }) => (
  <span className={s.tags}>
    {tags.map((x) => (
      <span key={x} className={`${s.tag} ${s[x]}`}>
        {TAGS[x]}
      </span>
    ))}
  </span>
);

const REC_TAGS: readonly (readonly Tag[])[] = [['compat'], ['hq'], ['small'], ['hq', 'small']];

function whyOf(c: FormatChoice, v: VideoStream | null, a: AudioStream | null): string {
  if (c.rec === 0) return v?.muxed ? 'H.264，几乎所有车机都能播' : 'H.264 + AAC 装 MP4，几乎所有车机都能播';
  if (c.rec === 1) return v?.muxed ? '网站给的最高一档，不转码' : 'MKV 原样封装，不转码';
  if (c.rec === 2) return '画面和声音都选小的，适合手机离线看';
  if (c.audioOut === 'mp3') return '转成 MP3，几乎所有车机都能播';
  return `原样保存${a ? nameOf(a) : ''} 音轨，音质零损失`;
}

function Recs({ streams, base, draft, durationSec, onPick }: { streams: StreamSet; base: SceneId; draft: FormatChoice; durationSec?: number; onPick(c: FormatChoice): void }) {
  return (
    <div className={s.recs} role="radiogroup" aria-label="推荐组合">
      {recommend(streams, base).map((c) => {
        if (!c) return null;
        const v = findVideo(streams, c.video);
        const a = findAudio(streams, c.audio);
        const tags = [...(c.audioOut === 'mp3' ? (['compat'] as const) : REC_TAGS[c.rec]), ...(v?.tags.includes('slow') ? (['slow'] as const) : [])];
        return (
          <label key={c.rec} className={s.rec}>
            <input type="radio" name="rec" checked={draft.rec === c.rec} onChange={() => onPick(c)} />
            <b>{c.label}</b>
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
  const [title, text] = EXPLAIN[topic ?? v?.codec ?? 'none'];

  // Opens on the current pick even when it sits far down the list.
  const cols = useRef<HTMLDivElement>(null);
  useEffect(() => {
    cols.current?.querySelectorAll('input:checked').forEach((x) => x.parentElement?.scrollIntoView({ block: 'nearest' }));
  }, []);

  const allowed = containerAllowed(v, a);
  const why: Partial<Record<Container, string>> = {
    ...(allowed.mp4 ? {} : { mp4: 'MP4 装不了这个编码' }),
    ...(allowed.webm ? {} : { webm: 'WebM 只能装 VP9/AV1 + Opus' }),
  };

  return (
    <div className={s.cols} ref={cols}>
      <div>
        <div className={s.colh}>
          视频流<span>{streams.video.length} 个可选</span>
        </div>
        <div className={`${s.list} ${s.video}`} role="radiogroup" aria-label="视频流">
          {streams.video.map((x) => (
            <label key={x.id} className={s.row} {...about(x.codec)}>
              <input type="radio" name="video" checked={draft.video === x.id} onChange={() => change({ video: x.id })} />
              <i className={s.rd} />
              <span className={s.res}>{x.res}</span>
              <span className={s.codec}>{x.name}</span>
              {x.muxed && <span className={`${s.tag} ${s.own}`}>自带音轨</span>}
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
            不要视频
          </label>
        )}
      </div>
      <div>
        <div className={s.colh}>
          音频流<span>{streams.audio.length} 个可选</span>
        </div>
        {streams.audio.length === 0 && <div className={`${s.none} ${s.off}`}>{muxed ? '声音已经在视频里，不用另选' : '这个链接没有音轨'}</div>}
        <div className={`${s.list} ${s.audio}`} role="radiogroup" aria-label="音频流">
          {streams.audio.map((x) => (
            <label key={x.id} className={s.row} {...about(`a-${x.codec}`)}>
              <input type="radio" name="audio" checked={draft.audio === x.id} onChange={() => change({ audio: x.id })} />
              <i className={s.rd} />
              <span className={s.codec}>{x.name}</span>
              {(x.kbps !== null || isSurround(x)) && <span>{x.kbps !== null && `${x.kbps} kbps`}{surround(x)}</span>}
              <Tags tags={x.tags} />
              <span className={s.size}>{x.sizeBytes === null ? '' : approx(x.sizeBytes)}</span>
            </label>
          ))}
        </div>
        {draft.video === null ? (
          <div className={s.optrow}>
            输出
            <Seg label="输出格式" value={draft.audioOut} options={OUTS} onChange={(audioOut) => change({ audioOut })} onHover={(x) => setTopic(x && `out-${x}`)} />
          </div>
        ) : a ? (
          <div className={s.optrow}>
            封装
            <Seg label="封装" value={draft.container} options={CONTAINERS} disabled={why} onChange={(container) => change({ container })} onHover={setTopic} />
          </div>
        ) : (
          <div className={`${s.optrow} ${s.off}`}>封装 由网站决定</div>
        )}
        <div className={s.explain}>
          <b>{title}</b>：{text}
        </div>
      </div>
    </div>
  );
}
