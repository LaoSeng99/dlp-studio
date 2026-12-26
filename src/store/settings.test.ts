import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { currentLang } from '../i18n';
import { createFakePlatform } from '../platform/fake';
import { createAppStore } from '.';

async function booted() {
  const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' });
  const store = createAppStore(platform);
  // Fresh stamps make boot skip the update checks; `stored` hides them from the assertions.
  for (const k of ['lastDepsCheck', 'lastAppCheck']) await platform.db.settings.set(k, JSON.stringify(Date.now()));
  await store.app.getState().bootstrap();
  return { platform, store, s: () => store.app.getState() };
}

const stored = async (p: ReturnType<typeof createFakePlatform>) => {
  const { lastDepsCheck: _, lastAppCheck: __, ...rest } = await p.db.settings.getAll();
  return rest;
};

describe('updateSettings', () => {
  it('changes memory at once and writes JSON to the database', async () => {
    const { platform, s } = await booted();
    const done = s().updateSettings({ skin: 'neutral', notifyOnDone: false });
    expect(s().settings).toMatchObject({ skin: 'neutral', notifyOnDone: false });
    expect(s().resolvedSkin).toBe('neutral');
    await done;
    expect(await stored(platform)).toEqual({ skin: '"neutral"', notifyOnDone: 'false' });
  });

  it('throws on an invalid value and leaves state and database alone', async () => {
    const { platform, s } = await booted();
    const before = s().settings;
    expect(() => s().updateSettings({ downloadLimit: 9 })).toThrow('downloadLimit');
    expect(s().settings).toBe(before);
    expect(await stored(platform)).toEqual({});
  });

  it('refuses before boot so a late read cannot overwrite the change', () => {
    const store = createAppStore(createFakePlatform({ sqlJs: () => initSqlJs() }));
    expect(() => store.app.getState().updateSettings({ skin: 'dark' })).toThrow('not loaded');
  });

  it('writes in call order even when the first write is slow', async () => {
    const { platform, s } = await booted();
    const set = platform.db.settings.set;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let first = true;
    platform.db.settings.set = async (k, v) => {
      if (first) {
        first = false;
        await gate;
      }
      return set(k, v);
    };
    const a = s().updateSettings({ skin: 'dark' });
    const b = s().updateSettings({ skin: 'neutral' });
    release();
    await Promise.all([a, b]);
    expect((await platform.db.settings.getAll()).skin).toBe('"neutral"');
  });

  it('resizes only the pool whose limit changed', async () => {
    const { store, s } = await booted();
    const download = vi.spyOn(store.pools.download, 'setLimit');
    const prefetch = vi.spyOn(store.pools.prefetch, 'setLimit');
    await s().updateSettings({ downloadLimit: 5 });
    expect(download).toHaveBeenCalledWith(5);
    expect(prefetch).not.toHaveBeenCalled();
  });

  it('keeps the new value and shows a toast when the write fails', async () => {
    const { platform, s } = await booted();
    platform.db.settings.set = () => Promise.reject('disk full');
    await s().updateSettings({ skin: 'dark' });
    expect(s().settings.skin).toBe('dark');
    expect(s().toast?.text).toBe('设置没能保存：disk full');
  });

  it('drops keys that are not settings', async () => {
    const { s } = await booted();
    await s().updateSettings({ skin: 'dark', bogus: 1 } as never);
    expect(s().settings).not.toHaveProperty('bogus');
  });
});

describe('language', () => {
  const open = async (language: string, saved?: string) => {
    const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light', language });
    for (const k of ['lastDepsCheck', 'lastAppCheck']) await platform.db.settings.set(k, JSON.stringify(Date.now()));
    if (saved) await platform.db.settings.set('language', JSON.stringify(saved));
    const store = createAppStore(platform);
    return store.app.getState();
  };

  it('follows the system before the settings are read, then the saved choice', async () => {
    const s = await open('en-US', 'zh-Hans');
    expect(currentLang()).toBe('en');
    await s.bootstrap();
    expect(currentLang()).toBe('zh-Hans');
  });

  it('changes at once, and goes back to the system', async () => {
    const s = await open('zh-CN');
    await s.bootstrap();
    void s.updateSettings({ language: 'en' });
    expect(currentLang()).toBe('en');
    void s.updateSettings({ language: 'system' });
    expect(currentLang()).toBe('zh-Hans');
  });
});

describe('resolvedSkin', () => {
  it('follows the system theme only while skin is system', async () => {
    const { platform, s } = await booted();
    expect(s().resolvedSkin).toBe('warm');
    platform.win.setTheme('dark');
    expect(s().resolvedSkin).toBe('dark');
    await s().updateSettings({ skin: 'neutral' });
    platform.win.setTheme('light');
    expect(s().resolvedSkin).toBe('neutral');
  });
});
