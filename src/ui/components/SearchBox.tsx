import { Icon } from './Icon';
import s from './SearchBox.module.css';

/** mock `.srch`. Esc clears it. */
export function SearchBox({ label, placeholder, value, onChange, wide }: { label: string; placeholder: string; value: string; onChange(v: string): void; wide?: boolean }) {
  return (
    <div className={wide ? `glass ${s.box} ${s.wide}` : `glass ${s.box}`}>
      <Icon name="search" />
      <input
        aria-label={label}
        placeholder={placeholder}
        value={value}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) onChange('');
        }}
      />
    </div>
  );
}
