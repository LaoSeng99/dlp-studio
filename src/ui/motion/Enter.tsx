import type { CSSProperties, ReactNode } from 'react';
import s from './Enter.module.css';

/** One block of the page-enter stagger (style.md §3, variant C). `i` is the block's order on the page. */
export function Enter({ i, className, children }: { i: number; className?: string; children: ReactNode }) {
  return (
    <div className={className ? `${s.enter} ${className}` : s.enter} style={{ '--i': i } as CSSProperties}>
      {children}
    </div>
  );
}
