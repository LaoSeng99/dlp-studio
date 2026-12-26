import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { isBusy } from '../../core/listSync';
import { badgeCount } from '../../core/queue';
import type { View } from '../../core/view';
import { useT } from '../../i18n/react';
import { useActions, useApp } from '../../store/context';
import type { Anchor } from '../../store/slices/app';
import s from './Nav.module.css';

interface Item {
  /** Also its text, `nav.<key>`. */
  key: 'queue' | 'lists' | 'history' | 'presets' | 'platforms' | 'deps' | 'settings';
  target: View;
  /** False for shortcuts that jump to a page without being that page's nav item. */
  owns: boolean;
  anchor?: Anchor;
  /** Shows the update dot while yt-dlp or this app has a new version. */
  dot?: boolean;
  /** Shows how many tasks are still on their way. */
  count?: boolean;
  /** Spins while any channel is being checked or synced. */
  spin?: boolean;
  icon: ReactNode;
}

const TOP: Item[] = [
  { key: 'queue', target: 'queue', owns: true, count: true, icon: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" /> },
  { key: 'lists', target: 'lists', owns: true, spin: true, icon: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /> },
  { key: 'history', target: 'history', owns: true, icon: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> },
  { key: 'presets', target: 'presets', owns: true, icon: <path d="M4 6h16M4 12h10M4 18h6" /> },
  {
    key: 'platforms', target: 'platforms', owns: true,
    icon: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  },
];

const BOTTOM: Item[] = [
  { key: 'deps', target: 'settings', owns: false, anchor: 'deps', dot: true, icon: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 9h6v6H9z" /></> },
  {
    key: 'settings', target: 'settings', owns: true,
    icon: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  },
];

export function Nav() {
  const view = useApp((st) => st.view);
  const newYtdlp = useApp((st) => st.updateState === 'available');
  const newApp = useApp((st) => st.appUpdate !== null);
  const active = useApp((st) => badgeCount(st.tasks, st.order));
  const syncing = useApp((st) => Object.values(st.runs).some(isBusy));
  const { setView } = useActions();
  const { t } = useT();
  const items = useRef(new Map<string, HTMLButtonElement>());
  const ind = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const on = items.current.get(view);
    if (!ind.current) return;
    ind.current.style.opacity = on ? '1' : '0';
    if (on) ind.current.style.top = `${on.offsetTop + 11}px`;
  }, [view]);

  const render = (it: Item) => {
    const on = it.owns && it.target === view;
    return (
      <button
        key={it.key}
        ref={(el) => {
          if (el && it.owns) items.current.set(it.target, el);
        }}
        className={on ? `${s.ni} ${s.on}` : s.ni}
        aria-current={on ? 'page' : undefined}
        onClick={() => setView(it.target, it.anchor)}
      >
        <svg className="ico" viewBox="0 0 24 24">{it.icon}</svg>
        {t(`nav.${it.key}`)}
        {it.count && active > 0 && (
          <span className={s.b} aria-label={t('nav.active', { count: active })}>
            {active}
          </span>
        )}
        {it.spin && syncing && <i className={s.mini} role="img" aria-label={t('nav.syncing')} />}
        {it.dot && (newYtdlp || newApp) && (
          <span className={s.dot} role="img" aria-label={t('nav.newVersion')} title={[newYtdlp && 'yt-dlp', newApp && 'dlp-studio'].filter(Boolean).map((name) => t('nav.newOf', { name: String(name) })).join('\n')} />
        )}
      </button>
    );
  };

  return (
    <nav className={s.nav}>
      {TOP.map(render)}
      <div className={s.sep} />
      <div ref={ind} className={s.ind} />
      {BOTTOM.map(render)}
    </nav>
  );
}
