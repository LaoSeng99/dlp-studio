import { afterEach, describe, expect, it } from 'vitest';
import { msg, raw } from '../shared/msg';
import { currentLang, i18n, setLanguage, t, tr } from '.';

afterEach(() => setLanguage('zh-Hans'));

describe('i18n', () => {
  it('starts in Chinese and switches before the call returns', () => {
    expect(t('settings.language')).toBe('语言');
    setLanguage('en');
    expect(currentLang()).toBe('en');
    expect(t('settings.language')).toBe('Language');
  });

  it('raw text passes through in every language', () => {
    setLanguage('en');
    expect(tr(raw('KeyError: x'))).toBe('KeyError: x');
    expect(tr(msg('settings.language'))).toBe('Language');
  });

  it('fills in variables, translates nested messages and does not escape', () => {
    i18n.addResource('en', 'translation', 'test.nested', '{{name}}: {{what}}');
    setLanguage('en');
    const m = { key: 'test.nested', params: { name: 'A & B', what: msg('settings.language') } } as unknown as Parameters<typeof tr>[0];
    expect(tr(m)).toBe('A & B: Language');
  });

  it('picks the English plural form', () => {
    i18n.addResources('en', 'translation', { 'test.n_one': '{{count}} task', 'test.n_other': '{{count}} tasks' });
    setLanguage('en');
    expect([0, 1, 2].map((count) => i18n.t('test.n', { count }))).toEqual(['0 tasks', '1 task', '2 tasks']);
  });
});
