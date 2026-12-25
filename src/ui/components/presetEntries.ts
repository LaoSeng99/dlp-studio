import { BUILTIN_PRESETS, SCENES } from '../../core/args/presets';
import type { Preset } from '../../core/args/types';
import { kindOfPreset } from '../../core/queue';
import type { MenuEntry } from './Menu';

/** The built-in presets, then the user's own under 「我的」. `marks` puts ♪ or ▶ before each name. */
export function presetEntries(mine: Preset[], currentId: string, onSelect: (id: string) => void, marks = false): MenuEntry[] {
  const entry = (p: Preset): MenuEntry => ({
    label: marks ? `${kindOfPreset(p.base) === 'music' ? '♪' : '▶'} ${p.name}` : p.name,
    sub: p.builtin ? SCENES[p.base].desc : `基于 ${SCENES[p.base].name}`,
    on: p.id === currentId,
    onSelect: () => onSelect(p.id),
  });
  return [...BUILTIN_PRESETS.map(entry), ...(mine.length > 0 ? [{ heading: '我的' }, ...mine.map(entry)] : [])];
}
