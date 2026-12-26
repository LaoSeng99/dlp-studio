import { BUILTIN_PRESETS, SCENES } from '../../core/args/presets';
import type { Preset } from '../../core/args/types';
import { kindOfPreset } from '../../core/queue';
import { t, tr } from '../../i18n';
import type { MenuEntry } from './Menu';

/** The built-in presets, then the user's own under their own heading. `marks` puts ♪ or ▶ before each name. */
export function presetEntries(mine: Preset[], currentId: string, onSelect: (id: string) => void, marks = false): MenuEntry[] {
  const entry = (p: Preset): MenuEntry => ({
    label: marks ? `${kindOfPreset(p.base) === 'music' ? '♪' : '▶'} ${tr(p.name)}` : tr(p.name),
    sub: p.builtin ? tr(SCENES[p.base].desc) : t('presets.basedOn', { name: SCENES[p.base].name }),
    on: p.id === currentId,
    onSelect: () => onSelect(p.id),
  });
  return [...BUILTIN_PRESETS.map(entry), ...(mine.length > 0 ? [{ heading: t('common.mine') }, ...mine.map(entry)] : [])];
}
