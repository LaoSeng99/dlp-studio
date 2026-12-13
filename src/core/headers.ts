/** `--add-headers FIELD:VALUE` (checked with yt-dlp --help). Field names are tokens; values cannot hold line breaks. */
const FIELD = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

/** One header per line, `Field: value` or `Field:value`. Bad lines come back as typed so the form can point at them. */
export function parseHeaders(text: string, referer = ''): { headers: string[]; bad: string[] } {
  const headers: string[] = [];
  const bad: string[] = [];
  if (referer.trim()) headers.push(`Referer:${referer.trim()}`);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const i = line.indexOf(':');
    const field = i > 0 ? line.slice(0, i).trim() : '';
    const value = i > 0 ? line.slice(i + 1).trim() : '';
    if (!FIELD.test(field) || !value) bad.push(line);
    else headers.push(`${field}:${value}`);
  }
  return { headers, bad };
}

export const headerArgs = (headers: string[]): string[] => headers.flatMap((h) => ['--add-headers', h]);
