import type zhHans from './locales/zh-Hans.json';

export const LANGS = ['zh-Hans', 'en'] as const;
export type Lang = (typeof LANGS)[number];

type Leaf<T> = { [K in keyof T & string]: T[K] extends string ? K : `${K}.${Leaf<T[K]>}` }[keyof T & string];
type Unplural<K> = K extends `${infer Base}_${'one' | 'other'}` ? Base : K;

/** Every key in zh-Hans.json, with the plural suffix taken off. */
export type MsgKey = Unplural<Leaf<typeof zhHans>>;

export type MsgParams = Record<string, string | number | Keyed>;
export interface Keyed {
  key: MsgKey;
  params?: MsgParams;
}

/** Text that is translated only when shown (ADR-0007). A plain string has no translation: yt-dlp's own errors, names the user typed. */
export type Msg = Keyed | string;

export const msg = (key: MsgKey, params?: MsgParams): Keyed => (params ? { key, params } : { key });
