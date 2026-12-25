import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import s from './Menu.module.css';

export type MenuEntry =
  /** `on` makes it one of a set to choose from; without it the entry is a plain action. */
  | { label: string; sub?: string; on?: boolean; danger?: boolean; onSelect(): void }
  | { heading: string }
  | 'sep';

const GAP = 4;

/** A popover under its anchor (mock `.hmenu.pop`), or under its `position: relative` parent without one. */
export function Menu({ entries, onClose, width = 230, label, anchor }: {
  entries: MenuEntry[];
  onClose(): void;
  width?: number;
  label: string;
  /** Hangs the menu from the body, right-aligned to it: a card's `overflow: hidden` would cut it off. */
  anchor?: HTMLElement;
}) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!anchor || !el) return;
    const r = anchor.getBoundingClientRect();
    const h = el.offsetHeight;
    const below = r.bottom + GAP + h <= window.innerHeight - 8;
    el.style.right = `${document.documentElement.clientWidth - r.right}px`;
    el.style.top = `${below ? r.bottom + GAP : Math.max(8, r.top - GAP - h)}px`;
  }, [anchor]);

  useEffect(() => {
    // The parent wraps the anchor too, so clicking the anchor toggles instead of closing and reopening.
    const down = (e: PointerEvent) => {
      const scope = anchor ? [anchor, box.current] : [box.current?.parentElement];
      if (!scope.some((el) => el?.contains(e.target as Node))) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    // Registered after the opening click has finished, or that click would close the menu at once.
    const t = setTimeout(() => document.addEventListener('pointerdown', down));
    document.addEventListener('keydown', key);
    // It does not follow its anchor, so it closes when that moves.
    if (anchor) {
      document.addEventListener('scroll', onClose, true);
      window.addEventListener('resize', onClose);
    }
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
      document.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose, anchor]);

  const menu = (
    <div ref={box} className={`${s.menu} ${anchor ? s.pop : s.under}`} style={{ width }} role="menu" aria-label={label}>
      {entries.map((e, i) =>
        e === 'sep' ? (
          <hr key={i} />
        ) : 'heading' in e ? (
          <div key={i} className={s.heading}>
            {e.heading}
          </div>
        ) : (
          <button
            key={i}
            type="button"
            role={e.on === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={e.on}
            className={e.danger ? s.danger : e.on ? s.on : undefined}
            onClick={() => {
              onClose();
              e.onSelect();
            }}
          >
            {e.label}
            {e.sub && <small>{e.sub}</small>}
          </button>
        ),
      )}
    </div>
  );
  return anchor ? createPortal(menu, document.body) : menu;
}
