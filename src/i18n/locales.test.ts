import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import en from '../shared/locales/en.json';
import zhHans from '../shared/locales/zh-Hans.json';

type Tree = { [k: string]: string | Tree };

const flat = (tree: Tree, at = ''): [string, string][] =>
  Object.entries(tree).flatMap(([k, v]) => (typeof v === 'string' ? [[at + k, v] as [string, string]] : flat(v, `${at}${k}.`)));

const PLURAL = /_(zero|one|two|few|many|other)$/;
const found = (re: RegExp, s: string) => [...new Set([...s.matchAll(re)].map((m) => m[1]))].sort();
const vars = (s: string) => found(/\{\{\s*(\w+)\s*\}\}/g, s);
// `<title>` without a slash is a placeholder the user reads, not a tag.
const tags = (s: string) => found(/<\/?(\w+)\/?>/g, s.replace(/<(\w+)>(?!.*<\/\1>)/g, ''));

/** What each message uses, with the plural forms of one message put together. */
function uses(tree: Tree) {
  const out: Record<string, { vars: string[]; tags: string[] }> = {};
  for (const [key, text] of flat(tree)) {
    const was = out[key.replace(PLURAL, '')] ?? { vars: [], tags: [] };
    out[key.replace(PLURAL, '')] = {
      vars: [...new Set([...was.vars, ...vars(text)])].sort(),
      tags: [...new Set([...was.tags, ...tags(text)])].sort(),
    };
  }
  return out;
}

const HAN = /\p{Script=Han}/u;

/** Every string, template, regex and JSX text with Han characters. Comments do not count. */
function hanText(source: string): string[] {
  const out: string[] = [];
  const walk = (n: ts.Node): void => {
    if ((ts.isLiteralExpression(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) && HAN.test(n.text)) out.push(n.text.trim());
    ts.forEachChild(n, walk);
  };
  walk(ts.createSourceFile('a.tsx', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX));
  return out;
}

const sources = import.meta.glob<string>('/src/{core,platform,store,ui,shared,i18n}/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });

// The name of a language is written in that language.
const ALLOWED = ['/src/ui/pages/settings/SettingsPage.tsx: 简体中文'];

describe('locales', () => {
  it('both languages have the same keys, variables and tags', () => {
    expect(uses(en)).toEqual(uses(zhHans));
  });

  it('English has both plural forms wherever it has one', () => {
    const keys = flat(en).map(([k]) => k);
    const lone = keys.filter((k) => /_(one|other)$/.test(k) && !keys.includes(k.endsWith('_one') ? k.replace(/_one$/, '_other') : k.replace(/_other$/, '_one')));
    expect(lone).toEqual([]);
  });

  it('English has no Han characters', () => {
    expect(flat(en).filter(([, v]) => HAN.test(v))).toEqual([]);
  });

  it('no text is written in the code itself', () => {
    const files = Object.entries(sources).filter(([f]) => !/\.test\.tsx?$/.test(f) && !f.startsWith('/src/platform/fake/'));
    expect(files.length).toBeGreaterThan(60);
    expect(files.flatMap(([f, s]) => hanText(s).map((text) => `${f}: ${text}`))).toEqual(ALLOWED);
  });

  it('finds text in strings, templates and JSX, and leaves comments', () => {
    expect(hanText("// 注释\nconst a = '甲' + `乙${1}`; const b = <i title=\"丙\">丁{/* 注释 */}</i>; const c = /戊/;")).toEqual(['甲', '乙', '丙', '丁', '/戊/']);
  });
});
