import { type ReactNode, useState } from 'react';
import c from './Card.module.css';
import { Icon } from './Icon';
import s from './RenameBox.module.css';

/** round8 R1: a heading edited in place. Enter or ✓ saves, Esc or ✕ gives up; a refused name keeps it open. */
export function RenameBox({ label, name, save, onDone, children }: {
  label: string;
  name: string;
  /** Returns why it refused, or null. */
  save(name: string): string | null;
  onDone(): void;
  /** Stays beside the box, inside the heading. */
  children?: ReactNode;
}) {
  const [text, setText] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = () => {
    const p = save(text);
    if (p) setProblem(p);
    else onDone();
  };
  return (
    <>
      <h2>
        <span className={s.ren}>
          <input
            aria-label={label}
            aria-invalid={problem !== null}
            autoFocus
            value={text}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setText(e.target.value);
              setProblem(null);
            }}
            onKeyDown={(e) => {
              // An IME confirms its candidate with Enter too.
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit();
              else if (e.key === 'Escape' && !e.nativeEvent.isComposing) onDone();
            }}
          />
          <button type="button" className={c.cb} aria-label="保存" title="保存" onClick={submit}>
            <Icon name="check" />
          </button>
          <button type="button" className={c.cb} aria-label="放弃" title="放弃" onClick={onDone}>
            <Icon name="x" />
          </button>
        </span>
        {children}
      </h2>
      {problem && (
        <div className={s.err} role="alert">
          {problem}
        </div>
      )}
    </>
  );
}
