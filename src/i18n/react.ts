import { useTranslation } from 'react-i18next';
import { currentLang, i18n, t, tr } from '.';

/** Redraws the component when the language changes. */
export function useT() {
  useTranslation(undefined, { i18n });
  return { t, tr, lang: currentLang() };
}
