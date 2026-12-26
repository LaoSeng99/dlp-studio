import { memo } from 'react';
import { depProblemShort, type TileState, tileProgress } from '../../../core/deps';
import { fmtBytes, fmtBytesOf } from '../../../core/fmt';
import { Trans, useT } from '../../../i18n/react';
import type { Dep } from '../../../shared/events';
import { type Msg, msg } from '../../../shared/msg';
import { useActions, useApp } from '../../../store/context';
import { DEPS } from '../../../store/slices/deps';
import { Button } from '../../components/controls';
import { Enter } from '../../motion/Enter';
import s from './SetupPage.module.css';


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
  const { t } = useT();
  return (
    <section className={s.setup}>
      <Enter i={0}>
        <h1>{t('setup.title')}</h1>
      </Enter>
      <Enter i={1}>
        <p>
          <Trans k="setup.intro" />
        </p>
      </Enter>
      <Enter i={2} className={s.tiles}>
        {DEPS.map((d) => (
          <Tile key={d} dep={d} />
        ))}
      </Enter>
      <Enter i={3}>
        <Button variant="go" disabled={!ready} onClick={() => setView('queue')}>
          {t('setup.start')}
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
  const { t, tr } = useT();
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
        <div className={s.c}>{center(tile, tr)}</div>
      </div>
      <div className={s.n}>{dep}</div>
      <div className={s.d}>
        {t(`setup.${dep}`)}
        <br />
        {meta || ' '}
      </div>
      <div className={s.s}>
        {tile.kind === 'error' ? (
          <Button title={tr(tile.message)} onClick={() => retry(dep)}>
            <Icon d={RETRY} />
            {tr(depProblemShort(tile.message))}
          </Button>
        ) : (
          <span className={tile.kind === 'done' ? s.ok : tile.kind === 'downloading' ? s.dim : undefined}>{tr(statusText(tile))}</span>
        )}
      </div>
    </div>
  );
});

const tagOf = (t: TileState) => ('tag' in t ? t.tag : null);

function center(t: TileState, tr: (m: Msg) => string) {
  switch (t.kind) {
    case 'done':
      return <span className={s.ok}><Icon d={CHECK} /></span>;
    case 'error':
      return <span className={s.err}><Icon d={ALERT} /></span>;
    case 'verifying':
      return <span className={s.word}>{tr(msg('setup.verifying'))}</span>;
    case 'extracting':
      return <span className={s.word}>{tr(msg('setup.extracting'))}</span>;
    default:
      return `${Math.round(tileProgress(t) * 100)}%`;
  }
}

function statusText(t: Exclude<TileState, { kind: 'error' }>): Msg {
  switch (t.kind) {
    case 'idle':
      return msg('setup.idle');
    case 'resolving':
      return msg('setup.resolving');
    case 'downloading':
      return fmtBytesOf(t.downloaded, t.total);
    case 'verifying':
      return msg('setup.comparing');
    case 'extracting':
      return msg('setup.unpacking');
    case 'done':
      return msg('setup.verified');
  }
}

