import { describe, expect, it } from 'vitest';
import { headerArgs, parseHeaders } from './headers';

describe('parseHeaders', () => {
  it('referer first, then one header per line, spaces around the colon dropped', () => {
    expect(parseHeaders('Origin: https://player.example\r\n\r\nX-Token:abc', ' https://player.example/ ')).toEqual({
      headers: ['Referer:https://player.example/', 'Origin:https://player.example', 'X-Token:abc'],
      bad: [],
    });
  });

  it('a value may contain colons; lines without a field or value are bad', () => {
    expect(parseHeaders('Referer: https://a.example:8080/x\nno colon here\n: novalue-field\nEmpty:\nBad Field: x')).toEqual({
      headers: ['Referer:https://a.example:8080/x'],
      bad: ['no colon here', ': novalue-field', 'Empty:', 'Bad Field: x'],
    });
  });

  it('headerArgs repeats the flag per header', () => {
    expect(headerArgs(['Referer:https://p.example/', 'Origin:https://p.example'])).toEqual([
      '--add-headers', 'Referer:https://p.example/', '--add-headers', 'Origin:https://p.example',
    ]);
  });
});
