import { memo } from 'react';
import { type TileState, tileProgress } from '../../../core/deps';
import { fmtBytes, fmtBytesOf } from '../../../core/fmt';
import type { Dep } from '../../../shared/events';
import { useActions, useApp } from '../../../store/context';
import { DEPS } from '../../../store/slices/deps';
import { Button } from '../../components/controls';
import { Enter } from '../../motion/Enter';
import s from './SetupPage.module.css';

const ABOUT: Record<Dep, string> = {
  'yt-dlp': '下载引擎',
  ffmpeg: '合并与转码',
  deno: '部分网站需要的 JS 运行时',
};

const R = 38;
const C = 2 * Math.PI * R;

const Icon = ({ d }: { d: string }) => (
  <svg className="ico" viewBox="0 0 24 24">
    <path d={d} />
  </svg>
);
const CHECK = 'm5 12 5 5 9-10';
const ALERT = 'M12 6v8M12 18v.01';
const RETRY = 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5';

export function SetupPage() {
  const ready = useApp((st) => DEPS.every((d) => st.deps[d].status?.installed));
  const { setView } = useActions();
  return (
    <section className={s.setup}>
      <Enter i={0}>
        <h1>先准备三个小工具</h1>
      </Enter>
      <Enter i={1}>
        <p>
          它们和你电脑上已装的版本互不影响，只放在 <b>%LOCALAPPDATA%\dlp-studio\bin</b>。下载后会和 GitHub Release 公布的 SHA256 比对。
        </p>
      </Enter>
      <Enter i={2} className={s.tiles}>
        {DEPS.map((d) => (
          <Tile key={d} dep={d} />
        ))}
      </Enter>
      <Enter i={3}>
        <Button variant="go" disabled={!ready} onClick={() => setView('queue')}>
          开始使用
          <svg className="ico" viewBox="0 0 24 24">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </Button>
      </Enter>
    </section>
  );
}

const Tile = memo(function Tile({ dep }: { dep: Dep }) {
  const tile = useApp((st) => st.deps[dep].tile);
  const { retry } = useActions();
  const color = tile.kind === 'done' ? 'var(--ok)' : tile.kind === 'error' ? 'var(--err)' : 'var(--accent)';
  const meta = [tagOf(tile), tile.kind === 'downloading' && tile.total > 0 ? fmtBytes(tile.total) : null].filter(Boolean).join(' · ');

  return (
    <div className={`glass ${s.tile}`} data-dep={dep} data-state={tile.kind}>
      <div className={s.rg}>
        <svg viewBox="0 0 88 88">
          <circle cx="44" cy="44" r={R} fill="none" stroke="var(--line)" strokeWidth="7" />
          <circle
            className={s.arc}
            cx="44" cy="44" r={R} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
            strokeDasharray={C} strokeDashoffset={C * (1 - tileProgress(tile))}
          />
        </svg>
        <div className={s.c}>{center(tile)}</div>
      </div>
      <div className={s.n}>{dep}</div>
      <div className={s.d}>
        {ABOUT[dep]}
        <br />
        {meta || ' '}
      </div>
      <div className={s.s}>
        {tile.kind === 'error' ? (
          <Button title={tile.message} onClick={() => retry(dep)}>
            <Icon d={RETRY} />
            {failText(tile.message)}，重试
          </Button>
        ) : (
          <span className={tile.kind === 'done' ? s.ok : tile.kind === 'downloading' ? s.dim : undefined}>{statusText(tile)}</span>
        )}
      </div>
    </div>
  );
});

const tagOf = (t: TileState) => ('tag' in t ? t.tag : null);

function center(t: TileState) {
  switch (t.kind) {
    case 'done':
      return <span className={s.ok}><Icon d={CHECK} /></span>;
    case 'error':
      return <span className={s.err}><Icon d={ALERT} /></span>;
    case 'verifying':
      return <span className={s.word}>校验中</span>;
    case 'extracting':
      return <span className={s.word}>解压中</span>;
    default:
      return `${Math.round(tileProgress(t) * 100)}%`;
  }
}

function statusText(t: Exclude<TileState, { kind: 'error' }>): string {
  switch (t.kind) {
    case 'idle':
      return '等待开始';
    case 'resolving':
      return '查询最新版本…';
    case 'downloading':
      return fmtBytesOf(t.downloaded, t.total);
    case 'verifying':
      return '比对 digest…';
    case 'extracting':
      return '解压到 bin…';
    case 'done':
      return '已校验 SHA256';
  }
}

const failText = (message: string) => (/timed? ?out|timeout/i.test(message) ? '网络超时' : '下载失败');
