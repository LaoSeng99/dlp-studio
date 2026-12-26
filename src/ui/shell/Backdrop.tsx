import { useEffect, useRef } from 'react';
import s from './Backdrop.module.css';

/** Every step redraws all the glass above, so a slow blur moves in few steps instead of at the screen's rate. */
const STEP_MS = 100;

/** The three blurred color blobs behind the window content; `drift` turns on their slow movement (style.md §3). */
export function Backdrop({ drift = true }: { drift?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!drift) return;
    const timer = setInterval(() => {
      if (!document.hasFocus()) return;
      for (const a of root.current?.getAnimations({ subtree: true }) ?? []) {
        if (a instanceof CSSAnimation) a.currentTime = Number(a.currentTime) + STEP_MS;
      }
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [drift]);
  return (
    <div ref={root} className={s.backdrop} data-drift={drift ? 'on' : 'off'} aria-hidden>
      {[s.w1, s.w2, s.w3].map((w) => (
        <div key={w} className={`${s.x} ${w}`}>
          <div className={s.y}>
            <div className={s.blob} />
          </div>
        </div>
      ))}
    </div>
  );
}
