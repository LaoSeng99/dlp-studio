import { type ReactNode, useEffect } from 'react';
import { Icon } from './Icon';
import s from './Modal.module.css';

/** mock `.modal-bg .modal`. Esc, the close button and a click on the backdrop all call onClose. */
export function Modal({ title, sub, width = 560, onClose, top = false, lead, tabs, foot, children }: {
  title: string;
  sub?: string;
  width?: number;
  onClose(): void;
  /** Lies over other windows: it alone gets Esc, and a click beside it does nothing. */
  top?: boolean;
  /** Left of the title, e.g. a thumbnail. */
  lead?: ReactNode;
  /** Between the title and the scrolling body. */
  tabs?: ReactNode;
  foot: ReactNode;
  children?: ReactNode;
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (top) e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', key, top);
    return () => document.removeEventListener('keydown', key, top);
  }, [onClose, top]);

  return (
    <div className={top ? `${s.bg} ${s.top}` : s.bg} onPointerDown={(e) => !top && e.target === e.currentTarget && onClose()}>
      <div className={s.modal} style={{ width }} role="dialog" aria-modal="true" aria-label={title}>
        <div className={s.mh}>
          {lead}
          <div className={s.mt}>
            <h3>{title}</h3>
            {sub && <small>{sub}</small>}
          </div>
          <button type="button" className={s.cb} aria-label="关闭" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {tabs}
        {children && <div className={s.mbody}>{children}</div>}
        <div className={children ? s.mfoot : `${s.mfoot} ${s.bare}`}>{foot}</div>
      </div>
    </div>
  );
}
