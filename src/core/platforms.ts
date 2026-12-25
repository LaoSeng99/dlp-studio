export interface Extractor {
  name: string;
  /** yt-dlp marks it as currently broken. */
  broken: boolean;
}

const BROKEN = / \(CURRENTLY BROKEN\)$/;

/** Reads `--list-extractors`, one name per line, already sorted without case. yt-dlp prints `generic` twice. */
export const parseExtractors = (lines: string[]): Extractor[] =>
  [...new Set(lines.map((l) => l.trim()))].filter(Boolean).map((l) => ({ name: l.replace(BROKEN, ''), broken: BROKEN.test(l) }));

export const INITIALS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] as const;

const initialOf = (name: string) => {
  const c = name[0].toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
};

export function filterExtractors(all: Extractor[], q: string): Extractor[] {
  const needle = q.trim().toLowerCase();
  return needle ? all.filter((e) => e.name.toLowerCase().includes(needle)) : all;
}

/** Only initials that have any; everything but A–Z goes under `#`. */
export function groupByInitial(list: Extractor[]): { initial: string; items: Extractor[] }[] {
  const by = new Map<string, Extractor[]>();
  for (const e of list) {
    const k = initialOf(e.name);
    by.set(k, [...(by.get(k) ?? []), e]);
  }
  return INITIALS.flatMap((initial) => (by.has(initial) ? [{ initial, items: by.get(initial)! }] : []));
}

/** Cuts a name into plain and matching pieces for the search highlight. */
export function highlight(name: string, q: string): { text: string; hit: boolean }[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [{ text: name, hit: false }];
  const low = name.toLowerCase();
  const out: { text: string; hit: boolean }[] = [];
  let from = 0;
  for (let i = low.indexOf(needle); i >= 0; i = low.indexOf(needle, from)) {
    if (i > from) out.push({ text: name.slice(from, i), hit: false });
    out.push({ text: name.slice(i, i + needle.length), hit: true });
    from = i + needle.length;
  }
  if (from < name.length) out.push({ text: name.slice(from), hit: false });
  return out;
}