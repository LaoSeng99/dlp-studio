import type { ReactElement } from 'react';
import { Trans as RawTrans, useTranslation } from 'react-i18next';
import type { MsgKey, MsgParams } from '../shared/msg';
import { currentLang, flatParams, i18n, t, tr } from '.';

/** Redraws the component when the language changes. */
export function useT() {
  useTranslation(undefined, { i18n });
  return { t, tr, lang: currentLang() };
}

/** For a text with elements inside. `<b>` and `<code>` work as they are, other tags come from `components`; values are never read as tags. */
export function Trans({ k, values, components }: { k: MsgKey; values?: MsgParams; components?: Record<string, ReactElement> }) {
  useT();
  return <RawTrans i18n={i18n} i18nKey={k as string} values={flatParams(values)} components={{ b: <b />, code: <code />, ...components }} />;
}
