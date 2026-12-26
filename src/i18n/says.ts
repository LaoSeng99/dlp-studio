import type { Msg } from '../shared/msg';
import { tr } from '.';

/** For tests: matches a message by what it reads as in the current language. */
export const says = (text: string | RegExp) => ({
  asymmetricMatch: (m: Msg) => (typeof text === 'string' ? tr(m) === text : text.test(tr(m))),
  toString: () => 'says',
  toAsymmetricMatcher: () => `says ${text}`,
});
