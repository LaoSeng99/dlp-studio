import { describe, expect, it } from 'vitest';

type Layer = 'core' | 'platform' | 'store' | 'ui' | 'shared' | 'i18n';

const FORBIDDEN_LAYERS: Record<Layer, Layer[]> = {
  core: ['platform', 'store', 'ui', 'i18n'],
  platform: ['core', 'store', 'ui', 'i18n'],
  store: ['ui'],
  ui: ['platform'],
  shared: ['core', 'platform', 'store', 'ui', 'i18n'],
  i18n: ['core', 'platform', 'store', 'ui'],
};

const CORE_FORBIDDEN_PACKAGES = [/^react(-dom)?(\/|$)/, /^@tauri-apps\//, /^motion(\/|$)/, /^zustand(\/|$)/, /^(react-)?i18next(\/|$)/];

const IMPORT_RE =
  /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

function importsOf(source: string): string[] {
  return [...source.matchAll(IMPORT_RE)].map((m) => m[1] ?? m[2] ?? m[3]);
}

function resolve(fromFile: string, spec: string): string {
  const parts = fromFile.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

function layerOf(path: string): Layer | null {
  const m = /^\/src\/([^/]+)\//.exec(path);
  const top = m?.[1];
  return top === 'core' || top === 'platform' || top === 'store' || top === 'ui' || top === 'shared' || top === 'i18n' ? top : null;
}

function violations(files: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    const layer = layerOf(file);
    // Tests may read messages in a language.
    if (!layer || file.endsWith('.test.ts')) continue;
    for (const spec of importsOf(source)) {
      if (spec.startsWith('.')) {
        const target = layerOf(resolve(file, spec) + '/');
        const outside = layer === 'shared' && target !== 'shared';
        if (outside || (target && FORBIDDEN_LAYERS[layer].includes(target))) out.push(`${file} -> ${spec}`);
      } else if (layer === 'shared' || (layer === 'core' && CORE_FORBIDDEN_PACKAGES.some((re) => re.test(spec)))) {
        out.push(`${file} -> ${spec}`);
      }
    }
  }
  return out;
}

const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });

describe('layering', () => {
  it('scans the real source tree', () => {
    expect(Object.keys(sources)).toContain('/src/core/runner/pool.ts');
    expect(Object.keys(sources)).toContain('/src/platform/tauri/runner.ts');
  });

  it('has no imports against the dependency direction', () => {
    expect(violations(sources)).toEqual([]);
  });

  it('flags each kind of violation', () => {
    const fake = {
      '/src/core/a.ts': "import { x } from '../platform/tauri/runner';\nimport React from 'react';",
      '/src/core/b.ts': "import { invoke } from '@tauri-apps/api/core';\nimport type { Seg } from './args/types';",
      '/src/platform/c.ts': "import { flatten } from '../core/args/build';\nimport type { RunEvent } from '../shared/events';",
      '/src/ui/d.tsx': "const m = import('../platform/tauri/deps');\nimport s from './d.module.css';",
      '/src/shared/e.ts': "import type { Segment } from '../core/args/types';",
      '/src/store/f.ts': "export { App } from '../ui/App';\nimport { Pool } from '../core/runner/pool';",
      '/src/core/g.ts': "import { t } from '../i18n';\nimport i18next from 'i18next';",
      '/src/main.tsx': "import App from './ui/App';\nimport { runJob } from './platform/tauri/runner';",
    };
    expect(violations(fake)).toEqual([
      '/src/core/a.ts -> ../platform/tauri/runner',
      '/src/core/a.ts -> react',
      '/src/core/b.ts -> @tauri-apps/api/core',
      '/src/platform/c.ts -> ../core/args/build',
      '/src/ui/d.tsx -> ../platform/tauri/deps',
      '/src/shared/e.ts -> ../core/args/types',
      '/src/store/f.ts -> ../ui/App',
      '/src/core/g.ts -> ../i18n',
      '/src/core/g.ts -> i18next',
    ]);
  });
});
