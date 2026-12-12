import { describe, expect, it } from 'vitest';
import tokens from '../styles/tokens.css?raw';
import { EASE, cssEase } from './easing';

const cssVar = (name: string) => {
  const m = tokens.match(new RegExp(`--${name}:\\s*cubic-bezier\\(([^)]*)\\)`));
  if (!m) throw new Error(`--${name} not found in tokens.css`);
  return m[1].split(',').map(Number);
};

describe('easing', () => {
  it.each([
    ['ease-std', EASE.std],
    ['ease-spring', EASE.spring],
    ['ease-spring-strong', EASE.springStrong],
  ] as const)('tokens.css --%s matches easing.ts', (name, bezier) => {
    expect(cssVar(name)).toEqual([...bezier]);
  });

  it('formats a bezier as css', () => {
    expect(cssEase(EASE.std)).toBe('cubic-bezier(0.2,0.9,0.2,1)');
  });
});
