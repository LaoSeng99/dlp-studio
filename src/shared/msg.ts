import type zhHans from './locales/zh-Hans.json';

export const LANGS = ['zh-Hans', 'en'] as const;
export type Lang = (typeof LANGS)[number];

type Leaf<T> = { [K in keyof T & string]: T[K] extends string ? K : `${K}.${Leaf<T[K]>}` }[keyof T & string];
type Unplural<K> = K extends `${infer Base}_${'one' | 'other'}` ? Base : K;

/** Every key in zh-Hans.json, with the plural suffix taken off. */
export type MsgKey = Unplural<Leaf<typeof zhHans>>;

export type MsgParams = Record<string, string | number | Msg>;

/** Text that is translated only when shown (ADR-0007). `raw` has no translation, such as yt-dlp's own errors. */
export type Msg = { key: MsgKey; params?: MsgParams } | { raw: string };

export const msg = (key: MsgKey, params?: MsgParams): Msg => (params ? { key, params } : { key });
export const raw = (text: string): Msg => ({ raw: text });
