import s from './Backdrop.module.css';

/** The three blurred color blobs behind the window content; `drift` turns on their slow movement (style.md §3). */
export function Backdrop({ drift = true }: { drift?: boolean }) {
  return (
    <div className={s.backdrop} data-drift={drift ? 'on' : 'off'} aria-hidden>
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
