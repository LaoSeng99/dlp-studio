import { useEffect, useRef } from 'react';
import s from './Menu.module.css';

export type MenuEntry =
  | { label: string; sub?: string; on?: boolean; onSelect(): void }
  | { heading: string }
  | 'sep';

/** A popover under its anchor (mock `.hmenu.pop`). Put it in a `position: relative` wrapper with the anchor. */
export function Menu({ entries, onClose, width = 230, label }: {
  entries: MenuEntry[];
  onClose(): void;
  width?: number;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // The parent wraps the anchor too, so clicking the anchor toggles instead of closing and reopening.
    const down = (e: PointerEvent) => {
      const scope = box.current?.parentElement ?? box.current;
      if (!scope?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    // Registered after the opening click has finished, or that click would close the menu at once.
    const t = setTimeout(() => document.addEventListener('pointerdown', down));
    document.addEventListener('keydown', key);
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [onClose]);

  return (
    <div ref={box} className={s.menu} style={{ width }} role="menu" aria-label={label}>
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
            role="menuitemradio"
            aria-checked={!!e.on}
            className={e.on ? s.on : undefined}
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
}
