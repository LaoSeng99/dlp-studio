import type { ButtonHTMLAttributes, ReactNode } from 'react';
import s from './controls.module.css';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'go' | 'pb' | 'soft' };

export function Button({ variant = 'pb', className, ...rest }: ButtonProps) {
  const base = variant === 'go' ? s.go : variant === 'soft' ? `${s.pb} ${s.soft}` : s.pb;
  return <button type="button" className={className ? `${base} ${className}` : base} {...rest} />;
}

export function Seg<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange(v: T): void;
  label: string;
}) {
  return (
    <div className={s.seg} role="radiogroup" aria-label={label}>
      {options.map(([k, text]) => (
        <button key={k} type="button" role="radio" aria-checked={k === value} className={k === value ? s.on : undefined} onClick={() => onChange(k)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange(on: boolean): void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={s.toggle} onClick={() => onChange(!on)}>
      <span className={s.sw} />
    </button>
  );
}

export function Stepper({ value, min, max, onChange, label }: {
  value: number;
  min: number;
  max: number;
  onChange(v: number): void;
  label: string;
}) {
  return (
    <div className={s.stepper} role="group" aria-label={label}>
      <button type="button" aria-label="减少" disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <b aria-live="polite">{value}</b>
      <button type="button" aria-label="增加" disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

export function OptRow({ label, desc, children }: { label: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <div className={s.opt}>
      <div className={s.ol}>
        <b>{label}</b>
        {desc && <span>{desc}</span>}
      </div>
      {children}
    </div>
  );
}
