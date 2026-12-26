import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useT } from '../../i18n/react';
import s from './controls.module.css';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'go' | 'pb' | 'soft' | 'ghost' | 'danger' };

export function Button({ variant = 'pb', className, ...rest }: ButtonProps) {
  const base = variant === 'go' ? s.go : variant === 'pb' ? s.pb : `${s.pb} ${s[variant]}`;
  return <button type="button" className={className ? `${base} ${className}` : base} {...rest} />;
}

export function Seg<T extends string>({ value, options, onChange, label, disabled, onHover }: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange(v: T): void;
  label: string;
  /** Options that cannot be chosen, with the reason as their tooltip. */
  disabled?: Partial<Record<T, string>>;
  onHover?(v: T | null): void;
}) {
  return (
    <div className={s.seg} role="radiogroup" aria-label={label}>
      {options.map(([k, text]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={k === value}
          className={k === value ? s.on : undefined}
          disabled={disabled?.[k] !== undefined}
          title={disabled?.[k]}
          onClick={() => onChange(k)}
          onMouseEnter={onHover && (() => onHover(k))}
          onMouseLeave={onHover && (() => onHover(null))}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** With `text`, the label is shown next to the switch (mock `.toggle-pill`); without it, only screen readers get it. */
export function Toggle({ on, onChange, label, text, disabled }: {
  on: boolean;
  onChange(on: boolean): void;
  label: string;
  text?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={text ? undefined : label}
      className={s.toggle}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span className={s.sw} />
      {text && label}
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
  const { t } = useT();
  return (
    <div className={s.stepper} role="group" aria-label={label}>
      <button type="button" aria-label={t('common.decrease')} disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <b aria-live="polite">{value}</b>
      <button type="button" aria-label={t('common.increase')} disabled={value >= max} onClick={() => onChange(value + 1)}>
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
