import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../shared/locales/en.json';
import zhHans from '../shared/locales/zh-Hans.json';
import { type Lang, LANGS, type Msg, type MsgKey, type MsgParams } from '../shared/msg';

export const i18n = i18next.createInstance();

// Both files are bundled, so with initAsync off, init and language changes are done before the call returns.
void i18n.use(initReactI18next).init({
  resources: { 'zh-Hans': { translation: zhHans }, en: { translation: en } },
  lng: 'zh-Hans',
  fallbackLng: 'zh-Hans',
  supportedLngs: [...LANGS],
  load: 'currentOnly',
  initAsync: false,
  // React escapes already; twice would show `&amp;` in titles.
  interpolation: { escapeValue: false },
});

export const currentLang = (): Lang => i18n.language as Lang;

export function setLanguage(lang: Lang): void {
  if (lang !== currentLang()) void i18n.changeLanguage(lang);
}

export const flatParams = (params: MsgParams = {}): Record<string, string | number> =>
  Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'object' ? tr(v) : v]));

export const t = (key: MsgKey, params?: MsgParams): string => i18n.t(key, flatParams(params));

export const tr = (m: Msg): string => (typeof m === 'string' ? m : t(m.key, m.params));

/** For text a user's data may hold from when another language was on. */
export const inEveryLang = (key: MsgKey): string[] => LANGS.map((lng) => i18n.t(key, { lng }));
