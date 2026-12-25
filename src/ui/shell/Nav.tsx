import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { isBusy } from '../../core/listSync';
import { badgeCount } from '../../core/queue';
import type { View } from '../../core/view';
import { useActions, useApp } from '../../store/context';
import type { Anchor } from '../../store/slices/app';
import s from './Nav.module.css';

interface Item {
  key: string;
  label: string;
  target: View;
  /** False for shortcuts that jump to a page without being that page's nav item. */
  owns: boolean;
  anchor?: Anchor;
  /** Shows the update dot while a yt-dlp update is available. */
  dot?: boolean;
  /** Shows how many tasks are still on their way. */
  count?: boolean;
  /** Spins while any channel is being checked or synced. */
  spin?: boolean;
  icon: ReactNode;
}

const TOP: Item[] = [
  { key: 'queue', label: '下载', target: 'queue', owns: true, count: true, icon: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" /> },
  { key: 'lists', label: '列表', target: 'lists', owns: true, spin: true, icon: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /> },
  { key: 'history', label: '历史', target: 'history', owns: true, icon: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> },
  { key: 'presets', label: '预设', target: 'presets', owns: true, icon: <path d="M4 6h16M4 12h10M4 18h6" /> },
  {
    key: 'platforms', label: '支持的平台', target: 'platforms', owns: true,
    icon: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  },
];

const BOTTOM: Item[] = [
  { key: 'deps', label: '组件', target: 'settings', owns: false, anchor: 'deps', dot: true, icon: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 9h6v6H9z" /></> },
  {
    key: 'settings', label: '设置', target: 'settings', owns: true,
    icon: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  },
];

export function Nav() {
  const view = useApp((st) => st.view);
  const updateAvailable = useApp((st) => st.updateState === 'available');
  const active = useApp((st) => badgeCount(st.tasks, st.order));
  const syncing = useApp((st) => Object.values(st.runs).some(isBusy));
  const { setView } = useActions();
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
        {it.label}
        {it.count && active > 0 && (
          <span className={s.b} aria-label={`${active} 个任务进行中`}>
            {active}
          </span>
        )}
        {it.spin && syncing && <i className={s.mini} role="img" aria-label="列表同步中" />}
        {it.dot && updateAvailable && <span className={s.dot} role="img" aria-label="有新版本" title="yt-dlp 有新版本" />}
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
