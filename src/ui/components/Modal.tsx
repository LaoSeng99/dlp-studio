import { type ReactNode, useEffect, useRef } from 'react';
import { useT } from '../../i18n/react';
import { Icon } from './Icon';
import s from './Modal.module.css';

const open: { level: number }[] = [];
const inFront = (me: { level: number }) => open.every((x, i) => x === me || x.level < me.level || (x.level === me.level && i < open.indexOf(me)));

/** mock `.modal-bg .modal`. Esc, the close button and a click on the backdrop all call onClose. */
export function Modal({ title, sub, width = 560, onClose, level = 0, lead, tabs, foot, children }: {
  title: string;
  sub?: string;
  width?: number;
  onClose(): void;
  /** 1 lies over another window, 2 over everything. Only the front one gets Esc, and a click beside a raised one does nothing. */
  level?: 0 | 1 | 2;
  /** Left of the title, e.g. a thumbnail. */
  lead?: ReactNode;
  /** Between the title and the scrolling body. */
  tabs?: ReactNode;
  foot: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useT();
  const me = useRef({ level });
  // Its own effect: a new onClose on every render must not move this window to the front.
  useEffect(() => {
    const entry = me.current;
    open.push(entry);
    return () => void open.splice(open.indexOf(entry), 1);
  }, []);
  useEffect(() => {
    const raised = level > 0;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !inFront(me.current)) return;
      if (raised) e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', key, raised);
    return () => document.removeEventListener('keydown', key, raised);
  }, [onClose, level]);

  return (
    <div className={level === 2 ? `${s.bg} ${s.top}` : s.bg} onPointerDown={(e) => level === 0 && e.target === e.currentTarget && onClose()}>
      <div className={s.modal} style={{ width }} role="dialog" aria-modal="true" aria-label={title}>
        <div className={s.mh}>
          {lead}
          <div className={s.mt}>
            <h3>{title}</h3>
            {sub && <small>{sub}</small>}
          </div>
          <button type="button" className={s.cb} aria-label={t('common.close')} onClick={onClose}>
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
