import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MsgKey } from '../shared/msg';
import { i18n } from '.';
import { Trans } from './react';

const K = 'test.trans' as MsgKey;
const html = (name: string) => renderToStaticMarkup(<Trans k={K} values={{ name }} />);

beforeAll(() => void i18n.addResource('zh-Hans', 'translation', K, 'x <b>{{name}}</b> y'));
afterAll(() => void i18n.removeResourceBundle('zh-Hans', 'test'));

describe('Trans', () => {
  it('puts the value inside the tag', () => {
    expect(html('Sintel')).toBe('x <b>Sintel</b> y');
  });

  it.each([
    ['A & B', 'A &amp; B'],
    ['<上传者>', '&lt;上传者&gt;'],
    ['a <b>c</b>', 'a &lt;b&gt;c&lt;/b&gt;'],
    ['&amp;', '&amp;amp;'],
    ['$t(settings.language)', '$t(settings.language)'],
    ['{{name}}', '{{name}}'],
  ])('shows %s exactly as it is', (name, shown) => {
    expect(html(name)).toBe(`x <b>${shown}</b> y`);
  });
});
